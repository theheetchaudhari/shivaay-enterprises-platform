import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Package,
  Plus,
  SlidersHorizontal,
  BellRing,
  History,
  Loader2,
  AlertTriangle,
  ArrowUpRight,
  ArrowDownRight,
  RotateCcw,
  Info,
} from 'lucide-react';
import { fetchProductMovements, formatINR } from './inventoryService';

function formatDateTime(isoString) {
  if (!isoString) return '—';
  return new Date(isoString).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function MetricTile({ label, value, subtext, valueClass = 'text-[#0F172A]' }) {
  return (
    <div className="bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] mb-1">
        {label}
      </p>
      <p className={`text-[15px] font-bold tabular-nums break-words ${valueClass}`}>
        {value}
      </p>
      {subtext && <p className="text-[11px] text-[#64748B] mt-0.5">{subtext}</p>}
    </div>
  );
}

const ProductInventoryDetailModal = ({
  product,
  onClose,
  onStockIn,
  onAdjust,
  onEditThreshold,
}) => {
  const [movements, setMovements] = useState([]);
  const [loadingMovements, setLoadingMovements] = useState(true);
  const [movementsError, setMovementsError] = useState(null);

  useEffect(() => {
    if (!product?.id) return undefined;
    let cancelled = false;

    (async () => {
      try {
        const rows = await fetchProductMovements(product.id, 10);
        if (!cancelled) {
          setMovements(rows);
          setMovementsError(null);
          setLoadingMovements(false);
        }
      } catch (err) {
        if (!cancelled) {
          setMovementsError(err.message || 'Failed to load recent movements.');
          setLoadingMovements(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [product?.id]);

  if (!product) return null;

  const purchasePriceText = formatINR(product.purchase_price);
  const sellingPriceText = formatINR(product.price);
  const purchaseValueText = formatINR(product.stockPurchaseValue);
  const salesValueText = formatINR(product.potentialSalesValue);
  const marginText = formatINR(product.potentialGrossMargin);

  return (
    <AnimatePresence>
      <motion.div
        key="product-detail-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 bg-black/50 z-50"
        onClick={onClose}
        aria-hidden="true"
      />
      <motion.div
        key="product-detail-modal"
        id="product-inventory-detail-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="product-detail-title"
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 24 }}
        transition={{ duration: 0.22, ease: 'easeOut' }}
        className="fixed z-50 inset-0 flex items-end sm:items-center justify-center p-0 sm:p-4 pointer-events-none"
      >
        <div className="bg-white rounded-t-[24px] sm:rounded-[20px] border border-[#E5E7EB] shadow-xl w-full max-w-[640px] max-h-[92vh] flex flex-col overflow-hidden pointer-events-auto">
          {/* Header */}
          <div className="flex items-start justify-between gap-3 px-5 sm:px-6 pt-5 pb-4 border-b border-[#F1F5F9] shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              {product.image_url ? (
                <img
                  src={product.image_url}
                  alt={product.name}
                  className="w-12 h-12 rounded-[12px] object-cover border border-[#E5E7EB] bg-[#F8FAFC] shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded-[12px] bg-[#F1F5F9] border border-[#E5E7EB] flex items-center justify-center shrink-0">
                  <Package size={20} className="text-[#94A3B8]" />
                </div>
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <span className="font-mono text-[11px] font-semibold text-[#334155] bg-[#F1F5F9] border border-[#E2E8F0] px-2 py-0.5 rounded-[6px]">
                    {product.sku}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${product.stockStatus.badgeClass}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${product.stockStatus.dotClass}`} />
                    {product.stockStatus.label}
                  </span>
                </div>
                <h3
                  id="product-detail-title"
                  className="text-[17px] font-bold text-[#0F172A] leading-snug truncate"
                >
                  {product.name}
                </h3>
              </div>
            </div>
            <button
              id="product-detail-close-btn"
              type="button"
              onClick={onClose}
              className="p-2 rounded-[10px] text-[#6B7280] hover:bg-[#F1F5F9] hover:text-[#0F172A] transition-colors shrink-0"
              aria-label="Close product details"
            >
              <X size={20} />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="px-5 sm:px-6 py-5 overflow-y-auto space-y-5">
            {/* Stock & Threshold Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <MetricTile
                label="Current Stock"
                value={`${product.quantity.toLocaleString('en-IN')} ${product.stock_unit}`}
                subtext={`Unit: ${product.stock_unit}`}
              />
              <MetricTile
                label="Low-Stock Threshold"
                value={`${product.low_stock_threshold.toLocaleString('en-IN')} ${product.stock_unit}`}
                subtext="Alerts when ≤ threshold"
              />
              <div className="col-span-2 sm:col-span-1 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] p-3 flex flex-col justify-between">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] mb-1">
                  Catalogue Status
                </p>
                <p className="text-[14px] font-bold text-[#0F172A]">
                  {product.is_active ? 'Active' : 'Inactive'}
                </p>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  {product.is_active ? 'Visible to buyers' : 'Hidden from storefront'}
                </p>
              </div>
            </div>

            {/* Pricing & Valuation Grid */}
            <div>
              <h4 className="text-[13px] font-bold text-[#0F172A] mb-2.5">
                Pricing &amp; Stock Valuation (per {product.stock_unit})
              </h4>
              <div className="grid grid-cols-2 gap-3">
                <MetricTile
                  label={`Purchase Price / ${product.stock_unit}`}
                  value={purchasePriceText ?? 'Not set'}
                  valueClass={purchasePriceText ? 'text-[#0F172A]' : 'text-[#D97706]'}
                />
                <MetricTile
                  label={`Selling Price / ${product.stock_unit}`}
                  value={sellingPriceText ?? 'Not set'}
                  valueClass={sellingPriceText ? 'text-[#0F172A]' : 'text-[#D97706]'}
                />
                <MetricTile
                  label="Stock Purchase Value"
                  value={purchaseValueText ?? 'Incomplete pricing'}
                  subtext={
                    purchaseValueText
                      ? `${product.quantity.toLocaleString('en-IN')} × ${purchasePriceText}`
                      : 'Set purchase price to value stock'
                  }
                  valueClass={purchaseValueText ? 'text-[#0F172A]' : 'text-[#D97706] text-[13px]'}
                />
                <MetricTile
                  label="Potential Sales Value"
                  value={salesValueText ?? 'Incomplete pricing'}
                  subtext={
                    salesValueText
                      ? `${product.quantity.toLocaleString('en-IN')} × ${sellingPriceText}`
                      : 'Set selling price to value sales'
                  }
                  valueClass={salesValueText ? 'text-[#0F172A]' : 'text-[#D97706] text-[13px]'}
                />
              </div>

              <div className="mt-3 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] p-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[12px] font-semibold text-[#334155]">
                    Potential Gross Margin (Estimate)
                  </p>
                  <p className="text-[11px] text-[#64748B]">
                    Before expenses &amp; taxes • Current-cost snapshot (not FIFO/weighted avg)
                  </p>
                </div>
                <p
                  className={`text-[16px] font-bold tabular-nums shrink-0 ${
                    marginText === null
                      ? 'text-[#D97706] text-[13px]'
                      : product.potentialGrossMargin >= 0
                      ? 'text-[#16A34A]'
                      : 'text-[#DC2626]'
                  }`}
                >
                  {marginText ?? 'Incomplete pricing'}
                </p>
              </div>

              {!product.hasCompletePricing && (
                <div className="mt-2.5 flex items-start gap-2 bg-[#FFFBEB] border border-[#FDE68A] rounded-[10px] px-3 py-2 text-[12px] text-[#92400E]">
                  <Info size={15} className="shrink-0 mt-0.5 text-[#D97706]" />
                  <span>
                    One or more prices are not configured. Missing prices are not treated as ₹0.00.
                  </span>
                </div>
              )}
            </div>

            {/* Recent Movement History */}
            <div>
              <div className="flex items-center justify-between mb-2.5">
                <h4 className="text-[13px] font-bold text-[#0F172A] flex items-center gap-1.5">
                  <History size={15} className="text-[#64748B]" />
                  Recent Stock Movements
                </h4>
                <span className="text-[11px] text-[#64748B]">Last 10 records</span>
              </div>

              {loadingMovements ? (
                <div className="flex items-center justify-center py-8 bg-[#F8FAFC] rounded-[12px] border border-[#E5E7EB]">
                  <Loader2 size={20} className="animate-spin text-[#0F172A]" />
                </div>
              ) : movementsError ? (
                <div className="flex items-center gap-2 bg-[#FEF2F2] border border-[#FECACA] rounded-[12px] p-3 text-[12px] text-[#991B1B]">
                  <AlertTriangle size={15} className="shrink-0 text-[#DC2626]" />
                  <span>{movementsError}</span>
                </div>
              ) : movements.length === 0 ? (
                <div className="bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] py-6 px-4 text-center text-[13px] text-[#64748B]">
                  No stock movements recorded for this product yet.
                </div>
              ) : (
                <div className="space-y-2">
                  {movements.map((m) => (
                    <div
                      key={m.id}
                      className="bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] p-3 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                              m.movement_type === 'stock_in'
                                ? 'bg-[#DCFCE7] text-[#16A34A]'
                                : m.movement_type === 'invoice_sale'
                                ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                                : m.movement_type === 'invoice_cancellation'
                                ? 'bg-[#F0FDF4] text-[#15803D]'
                                : 'bg-[#FFFBEB] text-[#D97706]'
                            }`}
                          >
                            {m.movement_type === 'stock_in' ? (
                              <ArrowUpRight size={11} />
                            ) : m.movement_type === 'invoice_sale' ? (
                              <ArrowDownRight size={11} />
                            ) : m.movement_type === 'invoice_cancellation' ? (
                              <RotateCcw size={10} />
                            ) : (
                              <SlidersHorizontal size={10} />
                            )}
                            {m.movement_type === 'stock_in'
                              ? 'Stock In'
                              : m.movement_type === 'invoice_sale'
                              ? 'Invoice Sale'
                              : m.movement_type === 'invoice_cancellation'
                              ? 'Invoice Cancel'
                              : 'Adjustment'}
                          </span>
                          <span className="text-[11px] text-[#64748B]">
                            {formatDateTime(m.created_at)}
                          </span>
                        </div>
                        <p className="text-[12px] text-[#334155] mt-1 break-words">{m.reason}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p
                          className={`text-[14px] font-bold tabular-nums ${
                            m.quantity_delta > 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                          }`}
                        >
                          {m.quantity_delta > 0 ? `+${m.quantity_delta}` : m.quantity_delta}
                        </p>
                        <p className="text-[11px] text-[#64748B] tabular-nums">
                          {m.quantity_before} → {m.quantity_after}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Footer Quick Actions */}
          <div className="px-5 sm:px-6 py-4 bg-[#F8FAFC] border-t border-[#F1F5F9] grid grid-cols-3 gap-2.5 shrink-0">
            <button
              id="detail-add-stock-btn"
              type="button"
              onClick={() => {
                onClose();
                onStockIn(product);
              }}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-[12px] text-[13px] font-semibold bg-[#0F172A] text-white hover:bg-[#1e293b] transition-colors"
            >
              <Plus size={15} />
              Add Stock
            </button>
            <button
              id="detail-adjust-stock-btn"
              type="button"
              onClick={() => {
                onClose();
                onAdjust(product);
              }}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-[12px] text-[13px] font-semibold bg-white text-[#374151] border border-[#E5E7EB] hover:bg-[#F1F5F9] transition-colors"
            >
              <SlidersHorizontal size={14} />
              Adjust
            </button>
            <button
              id="detail-threshold-btn"
              type="button"
              onClick={() => {
                onClose();
                onEditThreshold(product);
              }}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-[12px] text-[13px] font-semibold bg-white text-[#374151] border border-[#E5E7EB] hover:bg-[#F1F5F9] transition-colors"
            >
              <BellRing size={14} />
              Threshold
            </button>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
};

export default ProductInventoryDetailModal;
