import { supabase } from '../../../lib/supabase';
import {
  MOVEMENTS_PAGE_SIZE,
  getStockStatus,
  computeProductValuation,
} from './inventoryMetrics';

export {
  MOVEMENTS_PAGE_SIZE,
  formatINR,
  parseNullablePrice,
  getStockStatus,
  computeProductValuation,
  calculateInventorySummary,
} from './inventoryMetrics';

/**
 * Fetch all non-archived products joined with their inventory_balances row
 * and compute per-product valuation & stock status.
 */
export async function fetchInventoryItems() {
  const { data, error } = await supabase
    .from('products')
    .select(
      'id, name, sku, stock_unit, price, purchase_price, image_url, is_active, archived_at, created_at, inventory_balances(id, quantity, low_stock_threshold, updated_at)'
    )
    .is('archived_at', null)
    .order('name', { ascending: true });

  if (error) throw error;

  return (data ?? []).map((product) => {
    const balance = Array.isArray(product.inventory_balances)
      ? product.inventory_balances[0]
      : product.inventory_balances;

    const quantity = balance?.quantity ?? 0;
    const lowStockThreshold = balance?.low_stock_threshold ?? 0;
    const valuation = computeProductValuation(
      quantity,
      product.purchase_price,
      product.price
    );

    return {
      id: product.id,
      name: product.name,
      sku: product.sku,
      stock_unit: product.stock_unit || 'pcs',
      price: valuation.sellingPrice,
      purchase_price: valuation.purchasePrice,
      stockPurchaseValue: valuation.stockPurchaseValue,
      potentialSalesValue: valuation.potentialSalesValue,
      potentialGrossMargin: valuation.potentialGrossMargin,
      hasCompletePricing: valuation.hasCompletePricing,
      image_url: product.image_url,
      is_active: product.is_active ?? true,
      quantity,
      low_stock_threshold: lowStockThreshold,
      balance_updated_at: balance?.updated_at ?? null,
      stockStatus: getStockStatus(quantity, lowStockThreshold),
    };
  });
}

/**
 * Generate a unique UUID v4 client request ID for idempotent stock movements.
 */
export function createClientRequestId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Record a stock movement ('stock_in' or 'adjustment') via SECURITY DEFINER RPC.
 * Never mutates inventory_balances or inventory_movements directly.
 * Uses clientRequestId for server-side idempotency.
 */
export async function recordInventoryMovement({
  productId,
  movementType,
  quantityDelta,
  reason,
  clientRequestId,
}) {
  const { data, error } = await supabase.rpc('record_inventory_movement', {
    p_product_id: productId,
    p_movement_type: movementType,
    p_quantity_delta: quantityDelta,
    p_reason: reason,
    p_client_request_id: clientRequestId || createClientRequestId(),
  });

  if (error) {
    throw new Error(error.message || 'Failed to record inventory movement.');
  }

  return data;
}

/**
 * Update per-product low-stock threshold via SECURITY DEFINER RPC.
 */
export async function updateLowStockThreshold({ productId, threshold }) {
  const { data, error } = await supabase.rpc('update_low_stock_threshold', {
    p_product_id: productId,
    p_low_stock_threshold: threshold,
  });

  if (error) {
    throw new Error(error.message || 'Failed to update low-stock threshold.');
  }

  return data;
}

/**
 * Fetch paginated read-only stock movement audit history from inventory_movements.
 * Uses server-side pagination (20 records per page) and server-side filtering.
 */
export async function fetchStockMovements({
  productId = '',
  movementType = '',
  dateFrom = '',
  dateTo = '',
  searchQuery = '',
  matchingProductIds = [],
  page = 1,
  pageSize = MOVEMENTS_PAGE_SIZE,
} = {}) {
  const safePage = Math.max(1, page);
  const from = (safePage - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase
    .from('inventory_movements')
    .select(
      'id, product_id, product_name_snapshot, movement_type, quantity_delta, quantity_before, quantity_after, reason, created_by, created_at, products(sku, stock_unit)',
      { count: 'exact' }
    )
    .order('created_at', { ascending: false })
    .range(from, to);

  if (productId) {
    query = query.eq('product_id', productId);
  }

  if (movementType) {
    query = query.eq('movement_type', movementType);
  }

  if (dateFrom) {
    const start = new Date(`${dateFrom}T00:00:00`);
    if (!Number.isNaN(start.getTime())) {
      query = query.gte('created_at', start.toISOString());
    }
  }

  if (dateTo) {
    const end = new Date(`${dateTo}T23:59:59.999`);
    if (!Number.isNaN(end.getTime())) {
      query = query.lte('created_at', end.toISOString());
    }
  }

  const trimmedSearch = searchQuery.trim();
  if (trimmedSearch) {
    const escaped = trimmedSearch.replace(/[%_(),]/g, '\\$&');
    if (matchingProductIds.length > 0) {
      query = query.or(
        `product_name_snapshot.ilike.%${escaped}%,product_id.in.(${matchingProductIds.join(',')})`
      );
    } else {
      query = query.ilike('product_name_snapshot', `%${escaped}%`);
    }
  }

  const { data, count, error } = await query;
  if (error) throw error;

  const totalCount = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return {
    rows: data ?? [],
    totalCount,
    page: safePage,
    pageSize,
    totalPages,
  };
}

/**
 * Fetch recent movements for a single product (for the product detail panel).
 */
export async function fetchProductMovements(productId, limit = 10) {
  if (!productId) return [];
  const { data, error } = await supabase
    .from('inventory_movements')
    .select(
      'id, product_id, product_name_snapshot, movement_type, quantity_delta, quantity_before, quantity_after, reason, created_by, created_at'
    )
    .eq('product_id', productId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) throw error;
  return data ?? [];
}

/**
 * Fetch all products (including archived) for movement history product filter & SKU search.
 */
export async function fetchAllProductsForFilter() {
  const { data, error } = await supabase
    .from('products')
    .select('id, name, sku, stock_unit, archived_at')
    .order('name', { ascending: true });

  if (error) throw error;
  return data ?? [];
}

/**
 * Get currently authenticated admin user metadata for attribution display.
 */
export async function getCurrentAdminUser() {
  const { data, error } = await supabase.auth.getUser();
  if (error) return null;
  return data?.user ?? null;
}
