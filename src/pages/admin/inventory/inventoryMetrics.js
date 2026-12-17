/**
 * Pure inventory status, valuation, and formatting helpers.
 *
 * Valuation note:
 * Stock Purchase Value and Potential Gross Margin are calculated using each
 * product's current configured purchase_price and selling price (products.price)
 * per selected stock unit. This is a current-cost snapshot, NOT FIFO or
 * weighted-average costing, and gross margin is an estimate before expenses and taxes.
 */

export const MOVEMENTS_PAGE_SIZE = 20;

/**
 * Format a numeric value as INR (e.g. ₹1,234.50).
 * Returns null if the value is null, undefined, or non-finite so missing
 * prices are never silently formatted as ₹0.00.
 */
export function formatINR(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  const absFormatted = Math.abs(num).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return num < 0 ? `-\u20B9${absFormatted}` : `\u20B9${absFormatted}`;
}

/**
 * Normalize a nullable numeric price field. Returns null if unconfigured.
 */
export function parseNullablePrice(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

/**
 * Compute stock status badge metadata from current quantity and configured threshold.
 * - Out of Stock: quantity === 0
 * - Low Stock: quantity > 0 && quantity <= low_stock_threshold
 * - In Stock: quantity > low_stock_threshold
 */
export function getStockStatus(quantity, lowStockThreshold) {
  const qty = Number(quantity ?? 0);
  const threshold = Number(lowStockThreshold ?? 0);

  if (qty <= 0) {
    return {
      key: 'out_of_stock',
      label: 'Out of Stock',
      badgeClass: 'bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]',
      dotClass: 'bg-[#DC2626]',
    };
  }

  if (qty <= threshold) {
    return {
      key: 'low_stock',
      label: 'Low Stock',
      badgeClass: 'bg-[#FFFBEB] text-[#D97706] border border-[#FDE68A]',
      dotClass: 'bg-[#F59E0B]',
    };
  }

  return {
    key: 'in_stock',
    label: 'In Stock',
    badgeClass: 'bg-[#DCFCE7] text-[#16A34A] border border-[#BBF7D0]',
    dotClass: 'bg-[#16A34A]',
  };
}

/**
 * Compute per-product valuation fields without treating missing prices as zero.
 */
export function computeProductValuation(quantity, purchasePrice, sellingPrice) {
  const qty = Number(quantity ?? 0);
  const buy = parseNullablePrice(purchasePrice);
  const sell = parseNullablePrice(sellingPrice);

  const stockPurchaseValue = buy !== null ? qty * buy : null;
  const potentialSalesValue = sell !== null ? qty * sell : null;
  const potentialGrossMargin =
    stockPurchaseValue !== null && potentialSalesValue !== null
      ? potentialSalesValue - stockPurchaseValue
      : null;

  return {
    purchasePrice: buy,
    sellingPrice: sell,
    stockPurchaseValue,
    potentialSalesValue,
    potentialGrossMargin,
    hasCompletePricing: buy !== null && sell !== null,
  };
}

/**
 * Aggregate dashboard KPIs across inventory items.
 * - Never combines quantities across incompatible units.
 * - Tracks products with missing purchase or selling prices transparently.
 * - Computes Potential Gross Margin only over products with both prices set
 *   so missing purchase prices never falsely inflate gross margin.
 */
export function calculateInventorySummary(items) {
  const totalProducts = items.length;
  let inStockCount = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;

  let stockPurchaseValue = 0;
  let purchaseValuedCount = 0;
  let missingPurchasePriceCount = 0;

  let potentialSalesValue = 0;
  let salesValuedCount = 0;
  let missingSellingPriceCount = 0;

  let potentialGrossMargin = 0;
  let marginValuedCount = 0;
  let incompletePricingCount = 0;

  for (const item of items) {
    const statusKey = item.stockStatus?.key;
    if (statusKey === 'in_stock') inStockCount += 1;
    else if (statusKey === 'low_stock') lowStockCount += 1;
    else if (statusKey === 'out_of_stock') outOfStockCount += 1;

    if (item.stockPurchaseValue !== null && item.stockPurchaseValue !== undefined) {
      stockPurchaseValue += item.stockPurchaseValue;
      purchaseValuedCount += 1;
    } else {
      missingPurchasePriceCount += 1;
    }

    if (item.potentialSalesValue !== null && item.potentialSalesValue !== undefined) {
      potentialSalesValue += item.potentialSalesValue;
      salesValuedCount += 1;
    } else {
      missingSellingPriceCount += 1;
    }

    if (item.potentialGrossMargin !== null && item.potentialGrossMargin !== undefined) {
      potentialGrossMargin += item.potentialGrossMargin;
      marginValuedCount += 1;
    } else {
      incompletePricingCount += 1;
    }
  }

  return {
    totalProducts,
    inStockCount,
    lowStockCount,
    outOfStockCount,
    stockPurchaseValue: purchaseValuedCount > 0 ? stockPurchaseValue : null,
    purchaseValuedCount,
    missingPurchasePriceCount,
    potentialSalesValue: salesValuedCount > 0 ? potentialSalesValue : null,
    salesValuedCount,
    missingSellingPriceCount,
    potentialGrossMargin: marginValuedCount > 0 ? potentialGrossMargin : null,
    marginValuedCount,
    incompletePricingCount,
  };
}
