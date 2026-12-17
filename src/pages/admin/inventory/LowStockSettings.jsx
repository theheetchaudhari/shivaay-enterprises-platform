import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, BellRing, Loader2, AlertCircle, CheckCircle2 } from 'lucide-react';
import { updateLowStockThreshold } from './inventoryService';

const LowStockSettings = ({ product, onClose, onSuccess }) => {
  const [thresholdInput, setThresholdInput] = useState(
    product ? String(product.low_stock_threshold ?? 0) : '0'
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  if (!product) return null;

  const parsedThreshold = Number.parseInt(thresholdInput.trim(), 10);
  const isValid =
    /^\d+$/.test(thresholdInput.trim()) &&
    Number.isInteger(parsedThreshold) &&
    parsedThreshold >= 0;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!isValid) {
      setError('Threshold must be a whole number (0 or greater).');
      return;
    }

    setLoading(true);
    try {
      await updateLowStockThreshold({
        productId: product.id,
        threshold: parsedThreshold,
      });

      onSuccess?.(
        `Low-stock threshold for ${product.name} updated to ${parsedThreshold} ${product.stock_unit}.`
      );
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to update low-stock threshold.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        key="threshold-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 bg-black/50 z-50"
        onClick={() => !loading && onClose()}
        aria-hidden="true"
      />
      <motion.div
        key="threshold-modal"
        id="low-stock-threshold-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="low-stock-modal-title"
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 24 }}
        transition={{ duration: 0.22, ease: 'easeOut' }}
        className="fixed z-50 inset-0 flex items-end sm:items-center justify-center p-0 sm:p-4 pointer-events-none"
      >
        <div className="bg-white rounded-t-[24px] sm:rounded-[20px] border border-[#E5E7EB] shadow-xl w-full max-w-[420px] max-h-[92vh] overflow-y-auto pointer-events-auto">
          {/* Header */}
          <div className="flex items-start justify-between px-6 pt-6 pb-4 border-b border-[#F1F5F9]">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-[12px] bg-[#EFF6FF] border border-[#BFDBFE] flex items-center justify-center shrink-0">
                <BellRing size={20} className="text-[#2563EB]" />
              </div>
              <div>
                <h3 id="low-stock-modal-title" className="text-[16px] font-bold text-[#0F172A]">
                  Low-Stock Threshold
                </h3>
                <p className="text-[12px] text-[#6B7280] truncate max-w-[260px]">
                  {product.name} ({product.sku})
                </p>
              </div>
            </div>
            <button
              id="threshold-close-btn"
              type="button"
              onClick={() => !loading && onClose()}
              disabled={loading}
              className="p-1.5 rounded-[8px] text-[#6B7280] hover:bg-[#F1F5F9] hover:text-[#0F172A] transition-colors disabled:opacity-40"
              aria-label="Close modal"
            >
              <X size={18} />
            </button>
          </div>

          <form id="low-stock-threshold-form" onSubmit={handleSubmit} noValidate>
            <div className="px-6 py-5 space-y-4">
              <div className="flex items-center justify-between bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] px-4 py-2.5 text-[13px]">
                <span className="text-[#64748B] font-medium">Current Stock</span>
                <span className="font-bold text-[#0F172A] tabular-nums">
                  {product.quantity.toLocaleString('en-IN')} {product.stock_unit}
                </span>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="low-stock-threshold-input" className="text-[13px] font-semibold text-[#374151]">
                  Threshold ({product.stock_unit}) <span className="text-[#DC2626]">*</span>
                </label>
                <input
                  id="low-stock-threshold-input"
                  type="number"
                  min="0"
                  step="1"
                  value={thresholdInput}
                  onChange={(e) => {
                    setThresholdInput(e.target.value);
                    setError(null);
                  }}
                  disabled={loading}
                  className="w-full h-11 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] px-4 text-[15px] text-[#111827] focus:outline-none focus:border-[#0F172A] focus:ring-2 focus:ring-[#0F172A]/10"
                />
                <p className="text-[12px] text-[#64748B] leading-relaxed">
                  Product is marked <span className="font-semibold text-[#D97706]">Low Stock</span> when current
                  stock is less than or equal to this threshold (set <span className="font-mono">0</span> to only
                  alert when out of stock).
                </p>
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 bg-[#FEF2F2] border border-[#FECACA] rounded-[12px] px-3.5 py-2.5"
                >
                  <AlertCircle size={16} className="text-[#DC2626] shrink-0 mt-0.5" />
                  <p className="text-[12px] text-[#991B1B]">{error}</p>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 px-6 py-4 bg-[#F8FAFC] border-t border-[#F1F5F9]">
              <button
                type="button"
                onClick={onClose}
                disabled={loading}
                className="min-h-[44px] px-4 py-2.5 rounded-[12px] text-[14px] font-semibold text-[#374151] bg-white border border-[#E5E7EB] hover:bg-[#F1F5F9] transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                id="threshold-save-btn"
                type="submit"
                disabled={loading}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-[12px] text-[14px] font-semibold text-white bg-[#0F172A] hover:bg-[#1e293b] transition-colors disabled:opacity-60 shadow-sm"
              >
                {loading ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    Saving…
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={16} />
                    Save Threshold
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </motion.div>
    </AnimatePresence>
  );
};

export default LowStockSettings;
