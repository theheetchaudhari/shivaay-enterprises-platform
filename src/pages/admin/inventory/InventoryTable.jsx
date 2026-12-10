import { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Package,
  Plus,
  SlidersHorizontal,
  BellRing,
  Loader2,
  AlertTriangle,
  SearchX,
  Eye,
  ArrowRight,
} from 'lucide-react';
import { formatINR } from './inventoryService';

const fadeUp = {
  hidden: { opacity: 0, y: 16 },
  visible: (i = 0) => ({
    opacity: 1,
    y: 0,
    transition: { duration: 0.3, delay: Math.min(i * 0.04, 0.24), ease: 'easeOut' },
  }),
};

function ProductThumb({ src, name }) {
  const [imgError, setImgError] = useState(false);

  if (src && !imgError) {
    return (
      <img
        src={src}
        alt={name}
        onError={() => setImgError(true)}
        className="w-11 h-11 rounded-[10px] object-cover border border-[#E5E7EB] bg-[#F8FAFC] shrink-0"
      />
    );
  }

  return (
    <div className="w-11 h-11 rounded-[10px] bg-[#F1F5F9] border border-[#E5E7EB] flex items-center justify-center shrink-0">
      <Package size={18} className="text-[#94A3B8]" />
    </div>
  );
}

function StockStatusBadge({ status }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[12px] font-semibold px-2.5 py-1 rounded-full whitespace-nowrap ${status.badgeClass}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${status.dotClass}`} />
      {status.label}
    </span>
  );
}

function PriceDisplay({ value, suffix = '' }) {
  const formatted = formatINR(value);
  if (formatted === null) {
    return (
      <span className="inline-flex items-center text-[11px] font-semibold text-[#D97706] bg-[#FFFBEB] border border-[#FDE68A] px-2 py-0.5 rounded-full whitespace-nowrap">
        Not set
      </span>
    );
  }
  return (
    <span className="text-[13px] font-semibold text-[#0F172A] tabular-nums whitespace-nowrap">
      {formatted}
      {suffix && <span className="text-[11px] font-normal text-[#64748B]">{suffix}</span>}
    </span>
  );
}

function ValueDisplay({ value }) {
  const formatted = formatINR(value);
  if (formatted === null) {
    return (
      <span className="text-[12px] font-medium text-[#D97706] whitespace-nowrap">
        Incomplete
      </span>
    );
  }
  return (
    <span className="text-[13px] font-bold text-[#0F172A] tabular-nums whitespace-nowrap">
      {formatted}
    </span>
  );
}

function InventoryTableRow({
  item,
  onStockIn,
  onAdjust,
  onEditThreshold,
  onViewDetail,
}) {
  return (
    <tr
      id={`inventory-row-${item.id}`}
      className="hover:bg-[#F8FAFC] transition-colors border-b border-[#F1F5F9] last:border-b-0"
    >
      {/* Product Name & SKU */}
      <td className="px-5 py-4">
        <div className="flex items-center gap-3 min-w-0">
          <ProductThumb src={item.image_url} name={item.name} />
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => onViewDetail(item)}
              className="text-left text-[14px] font-semibold text-[#0F172A] hover:text-[#DC2626] transition-colors truncate max-w-[220px] block"
            >
              {item.name}
            </button>
            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
              <span className="inline-block font-mono text-[11px] font-semibold text-[#334155] bg-[#F1F5F9] border border-[#E2E8F0] px-2 py-0.5 rounded-[6px] whitespace-nowrap">
                {item.sku}
              </span>
              {!item.is_active && (
                <span className="inline-block text-[11px] font-medium text-[#6B7280] bg-[#F1F5F9] px-2 py-0.5 rounded-full">
                  Inactive
                </span>
              )}
            </div>
          </div>
        </div>
      </td>

      {/* Stock & Threshold */}
      <td className="px-4 py-4">
        <div className="flex flex-col gap-1">
          <div className="whitespace-nowrap">
            <span className="text-[15px] font-bold text-[#0F172A] tabular-nums">
              {item.quantity.toLocaleString('en-IN')}
            </span>
            <span className="ml-1 text-[12px] text-[#6B7280]">{item.stock_unit}</span>
          </div>
          <button
            id={`threshold-btn-${item.id}`}
            type="button"
            onClick={() => onEditThreshold(item)}
            className="inline-flex items-center gap-1 self-start text-[11px] font-semibold text-[#475569] hover:text-[#0F172A] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#E5E7EB] px-2 py-0.5 rounded-[6px] transition-colors"
            title="Configure low-stock threshold"
            aria-label={`Configure low-stock threshold for ${item.name}`}
          >
            <span>Min: {item.low_stock_threshold.toLocaleString('en-IN')}</span>
            <BellRing size={11} className="text-[#64748B]" />
          </button>
        </div>
      </td>

      {/* Unit Prices (Purchase / Selling) */}
      <td className="px-4 py-4">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-[#64748B] w-7">Buy:</span>
            <PriceDisplay value={item.purchase_price} suffix={`/${item.stock_unit}`} />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-[#64748B] w-7">Sell:</span>
            <PriceDisplay value={item.price} suffix={`/${item.stock_unit}`} />
          </div>
        </div>
      </td>

      {/* Stock Purchase Value */}
      <td className="px-4 py-4">
        <ValueDisplay value={item.stockPurchaseValue} />
      </td>

      {/* Potential Sales Value */}
      <td className="px-4 py-4">
        <ValueDisplay value={item.potentialSalesValue} />
      </td>

      {/* Stock Status */}
      <td className="px-4 py-4">
        <StockStatusBadge status={item.stockStatus} />
      </td>

      {/* Actions */}
      <td className="px-5 py-4">
        <div className="flex items-center justify-end gap-1.5">
          <button
            id={`stock-detail-btn-${item.id}`}
            type="button"
            onClick={() => onViewDetail(item)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[10px] text-[12px] font-semibold bg-white text-[#374151] border border-[#E5E7EB] hover:bg-[#F1F5F9] hover:text-[#0F172A] transition-colors"
            aria-label={`View details for ${item.name}`}
          >
            <Eye size={13} />
            Details
          </button>
          <button
            id={`stock-in-btn-${item.id}`}
            type="button"
            onClick={() => onStockIn(item)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[10px] text-[12px] font-semibold bg-[#0F172A] text-white hover:bg-[#1e293b] transition-colors shadow-2xs"
            aria-label={`Add stock for ${item.name}`}
          >
            <Plus size={13} />
            Add
          </button>
          <button
            id={`stock-adjust-btn-${item.id}`}
            type="button"
            onClick={() => onAdjust(item)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[10px] text-[12px] font-semibold bg-white text-[#374151] border border-[#E5E7EB] hover:bg-[#F1F5F9] hover:text-[#0F172A] transition-colors"
            aria-label={`Adjust stock for ${item.name}`}
          >
            <SlidersHorizontal size={13} />
            Adjust
          </button>
        </div>
      </td>
    </tr>
  );
}

function getStockBarProps(item) {
  const qty = Number(item.quantity) || 0;
  const threshold = Number(item.low_stock_threshold) || 0;
  const key = item.stockStatus?.key;

  const barColor =
    key === 'out_of_stock'
      ? 'bg-[#DC2626]'
      : key === 'low_stock'
      ? 'bg-[#F59E0B]'
      : 'bg-[#16A34A]';

  let percent;
  if (qty <= 0) {
    percent = 0;
  } else if (threshold <= 0) {
    percent = 100;
  } else {
    // Scale so 2x threshold fills 100% of the visual meter, with a small minimum visibility when > 0
    percent = Math.min(100, Math.max(8, Math.round((qty / (threshold * 2)) * 100)));
  }

  return { barColor, percent };
}

function InventoryMobileCard({
  item,
  index,
  onStockIn,
  onAdjust,
  onEditThreshold,
  onViewDetail,
}) {
  const { barColor, percent } = getStockBarProps(item);

  return (
    <motion.div
      id={`inventory-card-${item.id}`}
      variants={fadeUp}
      custom={index}
      initial="hidden"
      animate="visible"
      className="bg-white border border-[#E5E7EB] rounded-[14px] p-3.5 shadow-sm flex flex-col gap-2.5"
    >
      {/* Top: Thumb + Name + SKU + Status Badge */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <ProductThumb src={item.image_url} name={item.name} />
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onViewDetail(item)}
              className="text-left text-[14px] font-bold text-[#0F172A] hover:text-[#DC2626] leading-snug line-clamp-1 w-full"
            >
              {item.name}
            </button>
            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
              <span className="inline-block font-mono text-[10px] font-semibold text-[#475569] bg-[#F1F5F9] px-1.5 py-0.5 rounded-[5px]">
                {item.sku}
              </span>
              <span className="text-[11px] font-medium text-[#64748B]">
                {item.stock_unit}
              </span>
            </div>
          </div>
        </div>
        <div className="shrink-0">
          <StockStatusBadge status={item.stockStatus} />
        </div>
      </div>

      {/* Stock Level Visualization + Threshold */}
      <div className="space-y-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-1">
            <span className="text-[18px] font-bold text-[#0F172A] tabular-nums leading-none">
              {item.quantity.toLocaleString('en-IN')}
            </span>
            <span className="text-[11px] font-medium text-[#64748B]">{item.stock_unit} in stock</span>
          </div>
          <button
            id={`mobile-threshold-btn-${item.id}`}
            type="button"
            onClick={() => onEditThreshold(item)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#475569] hover:text-[#0F172A] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#E5E7EB] px-2 py-0.5 rounded-[6px] transition-colors shrink-0"
            aria-label={`Configure low-stock threshold for ${item.name}`}
          >
            <span>Min: {item.low_stock_threshold.toLocaleString('en-IN')}</span>
            <BellRing size={10} className="text-[#64748B]" />
          </button>
        </div>
        <div className="h-1.5 w-full rounded-full bg-[#F1F5F9] overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${barColor}`}
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>

      {/* Compact 2x2 Pricing & Valuation Strip */}
      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 bg-[#F8FAFC] rounded-[10px] px-2.5 py-2 border border-[#F1F5F9]">
        <div className="flex items-center justify-between gap-1 min-w-0">
          <span className="text-[11px] text-[#64748B] font-medium shrink-0">Buy</span>
          <PriceDisplay value={item.purchase_price} />
        </div>
        <div className="flex items-center justify-between gap-1 min-w-0">
          <span className="text-[11px] text-[#64748B] font-medium shrink-0">Sell</span>
          <PriceDisplay value={item.price} />
        </div>
        <div className="flex items-center justify-between gap-1 min-w-0">
          <span className="text-[11px] text-[#64748B] font-medium shrink-0">Cost Val</span>
          <ValueDisplay value={item.stockPurchaseValue} />
        </div>
        <div className="flex items-center justify-between gap-1 min-w-0">
          <span className="text-[11px] text-[#64748B] font-medium shrink-0">Sale Val</span>
          <ValueDisplay value={item.potentialSalesValue} />
        </div>
      </div>

      {/* Touch-Friendly Actions */}
      <div className="grid grid-cols-3 gap-2">
        <button
          id={`mobile-stock-in-btn-${item.id}`}
          type="button"
          onClick={() => onStockIn(item)}
          className="min-h-[38px] inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-[10px] text-[12px] font-semibold bg-[#0F172A] text-white hover:bg-[#1e293b] active:scale-[0.98] transition-all"
        >
          <Plus size={14} />
          Add
        </button>
        <button
          id={`mobile-stock-adjust-btn-${item.id}`}
          type="button"
          onClick={() => onAdjust(item)}
          className="min-h-[38px] inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-[10px] text-[12px] font-semibold bg-white text-[#374151] border border-[#E5E7EB] hover:bg-[#F1F5F9] active:scale-[0.98] transition-all"
        >
          <SlidersHorizontal size={13} />
          Adjust
        </button>
        <button
          id={`mobile-stock-detail-btn-${item.id}`}
          type="button"
          onClick={() => onViewDetail(item)}
          className="min-h-[38px] inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-[10px] text-[12px] font-semibold bg-[#F8FAFC] text-[#0F172A] border border-[#E5E7EB] hover:bg-[#F1F5F9] active:scale-[0.98] transition-all"
        >
          <Eye size={13} />
          Details
        </button>
      </div>
    </motion.div>
  );
}

const InventoryTable = ({
  items,
  totalActiveProducts = items.length,
  loading,
  error,
  hasFilters,
  onRetry,
  onClearFilters,
  onStockIn,
  onAdjust,
  onEditThreshold,
  onViewDetail,
}) => {
  if (loading) {
    return (
      <div
        id="inventory-table-loading"
        className="bg-white rounded-[16px] border border-[#E5E7EB] shadow-sm flex flex-col items-center justify-center py-20 gap-3"
      >
        <Loader2 size={32} className="animate-spin text-[#0F172A]" />
        <p className="text-[14px] font-medium text-[#64748B]">Loading inventory balances…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div
        id="inventory-table-error"
        className="bg-white rounded-[16px] border border-[#FECACA] shadow-sm flex flex-col items-center justify-center py-16 px-4 text-center"
      >
        <div className="w-12 h-12 rounded-full bg-[#FEF2F2] flex items-center justify-center mb-3">
          <AlertTriangle size={24} className="text-[#DC2626]" />
        </div>
        <h3 className="text-[16px] font-bold text-[#0F172A] mb-1">Failed to load inventory</h3>
        <p className="text-[13px] text-[#64748B] max-w-md mb-4">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="min-h-[44px] px-5 py-2.5 rounded-[12px] bg-[#0F172A] text-white text-[14px] font-semibold hover:bg-[#1e293b] transition-colors"
        >
          Try Again
        </button>
      </div>
    );
  }

  if (items.length === 0) {
    const showFilterEmpty = totalActiveProducts > 0 && hasFilters;
    return (
      <div
        id="inventory-table-empty"
        className="bg-white rounded-[16px] border border-[#E5E7EB] shadow-sm flex flex-col items-center justify-center py-16 px-4 text-center"
      >
        <div className="w-14 h-14 rounded-[16px] bg-[#F1F5F9] flex items-center justify-center mb-4">
          {showFilterEmpty ? (
            <SearchX size={26} className="text-[#94A3B8]" />
          ) : (
            <Package size={26} className="text-[#94A3B8]" />
          )}
        </div>
        <h3 className="text-[16px] font-bold text-[#0F172A] mb-1.5">
          {showFilterEmpty
            ? 'No matching products'
            : 'No active products available for inventory.'}
        </h3>
        <p className="text-[13px] text-[#64748B] max-w-md mb-5 leading-relaxed">
          {showFilterEmpty
            ? 'Try adjusting your search query or stock status filter.'
            : 'Archived products cannot receive stock movements. Restore an archived product or create a new product in Admin Products to manage stock.'}
        </p>
        {showFilterEmpty ? (
          <button
            type="button"
            onClick={onClearFilters}
            className="min-h-[44px] px-5 py-2.5 rounded-[12px] bg-[#F1F5F9] text-[#0F172A] text-[14px] font-semibold hover:bg-[#E2E8F0] transition-colors"
          >
            Clear Filters
          </button>
        ) : (
          <Link
            id="inventory-go-to-products-link"
            to="/admin/products"
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-[12px] bg-[#0F172A] text-white text-[14px] font-semibold hover:bg-[#1e293b] transition-colors shadow-sm"
          >
            Go to Admin Products
            <ArrowRight size={16} />
          </Link>
        )}
      </div>
    );
  }

  return (
    <>
      {/* Desktop Table (lg+) */}
      <div className="hidden lg:block bg-white rounded-[16px] border border-[#E5E7EB] shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table id="inventory-table" className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E5E7EB]">
                <th className="px-5 py-3.5 text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Product &amp; SKU
                </th>
                <th className="px-4 py-3.5 text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Stock &amp; Min
                </th>
                <th className="px-4 py-3.5 text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Unit Prices
                </th>
                <th className="px-4 py-3.5 text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Purchase Value
                </th>
                <th className="px-4 py-3.5 text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Potential Sales
                </th>
                <th className="px-4 py-3.5 text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Status
                </th>
                <th className="px-5 py-3.5 text-[12px] font-semibold uppercase tracking-wider text-[#64748B] text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <InventoryTableRow
                  key={item.id}
                  item={item}
                  onStockIn={onStockIn}
                  onAdjust={onAdjust}
                  onEditThreshold={onEditThreshold}
                  onViewDetail={onViewDetail}
                />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile & Tablet Cards (< lg) */}
      <div className="lg:hidden grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
        {items.map((item, i) => (
          <InventoryMobileCard
            key={item.id}
            item={item}
            index={i}
            onStockIn={onStockIn}
            onAdjust={onAdjust}
            onEditThreshold={onEditThreshold}
            onViewDetail={onViewDetail}
          />
        ))}
      </div>
    </>
  );
};

export default InventoryTable;
