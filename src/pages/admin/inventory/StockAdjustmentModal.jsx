import { useState, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  SlidersHorizontal,
  Loader2,
  AlertCircle,
  ArrowRight,
  CheckCircle2,
} from 'lucide-react';
import { recordInventoryMovement, createClientRequestId } from './inventoryService';
import CustomSelect from './CustomSelect';

const StockAdjustmentModal = ({
  open,
  products,
  initialProduct,
  onClose,
  onSuccess,
}) => {
  const [productId, setProductId] = useState(initialProduct?.id || products[0]?.id || '');
  const [deltaInput, setDeltaInput] = useState('');
  const [reason, setReason] = useState('');
  const [step, setStep] = useState('edit'); // 'edit' | 'review'
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const isSubmittingRef = useRef(false);
  const clientRequestIdRef = useRef(null);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === productId) || null,
    [products, productId]
  );

  const trimmedDelta = deltaInput.trim();
  const parsedDelta = /^-?\d+$/.test(trimmedDelta) || /^\+\d+$/.test(trimmedDelta)
    ? Number.parseInt(trimmedDelta, 10)
    : NaN;
  const isValidDelta = Number.isInteger(parsedDelta) && parsedDelta !== 0;

  const resultingStock = selectedProduct && isValidDelta
    ? selectedProduct.quantity + parsedDelta
    : null;

  const handleReview = (e) => {
    e.preventDefault();
    setError(null);

    if (!selectedProduct) {
      setError('Please select a product.');
      return;
    }

    if (!isValidDelta) {
      setError('Enter a non-zero whole number (e.g. 5 or -3).');
      return;
    }

    if (selectedProduct.quantity + parsedDelta < 0) {
      setError(
        `Insufficient stock: current balance is ${selectedProduct.quantity} ${selectedProduct.stock_unit}, cannot adjust by ${parsedDelta}.`
      );
      return;
    }

    if (!reason.trim()) {
      setError('Please enter a mandatory reason for this adjustment.');
      return;
    }

    setStep('review');
  };

  const handleConfirm = async () => {
    if (isSubmittingRef.current) return;
    if (!selectedProduct || !isValidDelta || !reason.trim()) return;
    isSubmittingRef.current = true;
    setLoading(true);
    setError(null);

    if (!clientRequestIdRef.current) {
      clientRequestIdRef.current = createClientRequestId();
    }

    try {
      await recordInventoryMovement({
        productId: selectedProduct.id,
        movementType: 'adjustment',
        quantityDelta: parsedDelta,
        reason: reason.trim(),
        clientRequestId: clientRequestIdRef.current,
      });

      clientRequestIdRef.current = null;
      const sign = parsedDelta > 0 ? `+${parsedDelta}` : String(parsedDelta);
      onSuccess?.(
        `Adjusted ${selectedProduct.name} by ${sign} ${selectedProduct.stock_unit}.`
      );
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to adjust stock. Please try again.');
      setStep('edit');
    } finally {
      isSubmittingRef.current = false;
      setLoading(false);
    }
  };

  if (!open) return null;

  return (
    <AnimatePresence>
      <motion.div
        key="stock-adjust-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 bg-black/50 z-50"
        onClick={() => !loading && onClose()}
        aria-hidden="true"
      />
      <motion.div
        key="stock-adjust-modal"
        id="stock-adjustment-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="stock-adjustment-modal-title"
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 24 }}
        transition={{ duration: 0.22, ease: 'easeOut' }}
        className="fixed z-50 inset-0 flex items-end sm:items-center justify-center p-0 sm:p-4 pointer-events-none"
      >
        <div className="bg-white rounded-t-[24px] sm:rounded-[20px] border border-[#E5E7EB] shadow-xl w-full max-w-[480px] max-h-[92vh] overflow-y-auto pointer-events-auto">
          {/* Header */}
          <div className="flex items-start justify-between px-6 pt-6 pb-4 border-b border-[#F1F5F9]">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-[12px] bg-[#FFFBEB] border border-[#FDE68A] flex items-center justify-center shrink-0">
                <SlidersHorizontal size={20} className="text-[#D97706]" />
              </div>
              <div>
                <h3 id="stock-adjustment-modal-title" className="text-[16px] font-bold text-[#0F172A]">
                  {step === 'review' ? 'Review Stock Adjustment' : 'Stock Adjustment'}
                </h3>
                <p className="text-[12px] text-[#6B7280]">
                  {step === 'review'
                    ? 'Confirm the adjustment before saving'
                    : 'Correct stock count (+ or -). Negative stock is blocked.'}
                </p>
              </div>
            </div>
            <button
              id="stock-adjust-close-btn"
              type="button"
              onClick={() => !loading && onClose()}
              disabled={loading}
              className="p-1.5 rounded-[8px] text-[#6B7280] hover:bg-[#F1F5F9] hover:text-[#0F172A] transition-colors disabled:opacity-40"
              aria-label="Close modal"
            >
              <X size={18} />
            </button>
          </div>

          {step === 'edit' ? (
            <form id="stock-adjustment-form" onSubmit={handleReview} noValidate>
              <div className="px-6 py-5 space-y-4">
                {/* Product selector */}
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="stock-adjust-product" className="text-[13px] font-semibold text-[#374151]">
                    Product <span className="text-[#DC2626]">*</span>
                  </label>
                  <CustomSelect
                    id="stock-adjust-product"
                    value={productId}
                    onChange={(val) => {
                      setProductId(val);
                      clientRequestIdRef.current = null;
                      setError(null);
                    }}
                    disabled={loading}
                    searchable
                    searchPlaceholder="Search product or SKU…"
                    ariaLabel="Select product"
                    options={products.map((p) => ({
                      value: p.id,
                      label: p.name,
                      sublabel: `${p.sku} • ${p.quantity.toLocaleString('en-IN')} ${p.stock_unit}`,
                    }))}
                  />
                </div>

                {/* Current stock */}
                {selectedProduct && (
                  <div className="flex items-center justify-between bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] px-4 py-2.5 text-[13px]">
                    <span className="text-[#64748B] font-medium">Current Stock</span>
                    <span className="font-bold text-[#0F172A] tabular-nums">
                      {selectedProduct.quantity.toLocaleString('en-IN')} {selectedProduct.stock_unit}
                    </span>
                  </div>
                )}

                {/* Adjustment quantity */}
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="stock-adjust-delta" className="text-[13px] font-semibold text-[#374151]">
                    Adjustment Quantity {selectedProduct ? `(${selectedProduct.stock_unit})` : ''}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    id="stock-adjust-delta"
                    type="number"
                    step="1"
                    placeholder="Use positive (e.g. 5) or negative (e.g. -3)"
                    value={deltaInput}
                    onChange={(e) => {
                      setDeltaInput(e.target.value);
                      clientRequestIdRef.current = null;
                      setError(null);
                    }}
                    disabled={loading}
                    className="w-full h-11 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] px-4 text-[15px] text-[#111827] placeholder-[#9CA3AF] focus:outline-none focus:border-[#0F172A] focus:ring-2 focus:ring-[#0F172A]/10"
                  />
                  {resultingStock !== null && (
                    <p
                      className={`text-[12px] font-medium ${
                        resultingStock < 0 ? 'text-[#DC2626]' : 'text-[#64748B]'
                      }`}
                    >
                      Resulting stock:{' '}
                      <span className="font-bold tabular-nums">
                        {resultingStock.toLocaleString('en-IN')} {selectedProduct?.stock_unit}
                      </span>
                      {resultingStock < 0 ? ' (cannot be negative)' : ''}
                    </p>
                  )}
                </div>

                {/* Reason */}
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="stock-adjust-reason" className="text-[13px] font-semibold text-[#374151]">
                    Reason <span className="text-[#DC2626]">*</span>
                  </label>
                  <textarea
                    id="stock-adjust-reason"
                    rows={2}
                    placeholder="e.g. Damaged bottles, Physical audit correction"
                    value={reason}
                    onChange={(e) => {
                      setReason(e.target.value);
                      clientRequestIdRef.current = null;
                      setError(null);
                    }}
                    disabled={loading}
                    className="w-full bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] px-4 py-2.5 text-[14px] text-[#111827] placeholder-[#9CA3AF] focus:outline-none focus:border-[#0F172A] focus:ring-2 focus:ring-[#0F172A]/10 resize-none"
                  />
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
                  className="min-h-[44px] px-4 py-2.5 rounded-[12px] text-[14px] font-semibold text-[#374151] bg-white border border-[#E5E7EB] hover:bg-[#F1F5F9] transition-colors"
                >
                  Cancel
                </button>
                <button
                  id="stock-adjust-review-btn"
                  type="submit"
                  className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-[12px] text-[14px] font-semibold text-white bg-[#0F172A] hover:bg-[#1e293b] transition-colors shadow-sm"
                >
                  Review
                  <ArrowRight size={15} />
                </button>
              </div>
            </form>
          ) : (
            <div>
              <div className="px-6 py-5 space-y-4">
                <div className="bg-[#F8FAFC] border border-[#E5E7EB] rounded-[14px] p-4 space-y-3">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="text-[#64748B]">Product</span>
                    <span className="font-bold text-[#0F172A] text-right">
                      {selectedProduct?.name}{' '}
                      <span className="font-mono text-[11px] text-[#64748B]">({selectedProduct?.sku})</span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="text-[#64748B]">Current Stock</span>
                    <span className="font-semibold text-[#334155] tabular-nums">
                      {selectedProduct?.quantity.toLocaleString('en-IN')} {selectedProduct?.stock_unit}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="text-[#64748B]">Adjustment</span>
                    <span
                      className={`font-bold tabular-nums ${
                        parsedDelta > 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                      }`}
                    >
                      {parsedDelta > 0 ? `+${parsedDelta}` : parsedDelta} {selectedProduct?.stock_unit}
                    </span>
                  </div>
                  <div className="pt-2.5 border-t border-[#E5E7EB] flex items-center justify-between text-[14px]">
                    <span className="font-semibold text-[#0F172A]">New Stock Balance</span>
                    <span className="font-bold text-[#0F172A] tabular-nums">
                      {resultingStock?.toLocaleString('en-IN')} {selectedProduct?.stock_unit}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-[#E5E7EB]">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8] mb-1">
                      Reason
                    </p>
                    <p className="text-[13px] text-[#334155]">{reason.trim()}</p>
                  </div>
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
                  onClick={() => setStep('edit')}
                  disabled={loading}
                  className="min-h-[44px] px-4 py-2.5 rounded-[12px] text-[14px] font-semibold text-[#374151] bg-white border border-[#E5E7EB] hover:bg-[#F1F5F9] transition-colors disabled:opacity-50"
                >
                  Back
                </button>
                <button
                  id="stock-adjust-confirm-btn"
                  type="button"
                  onClick={handleConfirm}
                  disabled={loading}
                  className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-[12px] text-[14px] font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] transition-colors disabled:opacity-60 shadow-sm"
                >
                  {loading ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      Applying…
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={16} />
                      Confirm Adjustment
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </AnimatePresence>
  );
};

export default StockAdjustmentModal;
