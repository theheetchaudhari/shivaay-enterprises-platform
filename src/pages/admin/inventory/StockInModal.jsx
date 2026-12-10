import { useState, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  PackagePlus,
  Loader2,
  AlertCircle,
  ArrowRight,
  CheckCircle2,
} from 'lucide-react';
import { recordInventoryMovement, createClientRequestId } from './inventoryService';
import CustomSelect from './CustomSelect';

const StockInModal = ({
  open,
  products,
  initialProduct,
  onClose,
  onSuccess,
}) => {
  const [productId, setProductId] = useState(initialProduct?.id || products[0]?.id || '');
  const [quantity, setQuantity] = useState('');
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

  const parsedQty = Number.parseInt(quantity, 10);
  const isValidQty = Number.isInteger(parsedQty) && parsedQty > 0 && String(parsedQty) === quantity.trim();

  const handleReview = (e) => {
    e.preventDefault();
    setError(null);

    if (!selectedProduct) {
      setError('Please select a product.');
      return;
    }

    if (!isValidQty) {
      setError('Quantity to add must be a whole number greater than 0.');
      return;
    }

    if (!reason.trim()) {
      setError('Please enter a reason for adding stock.');
      return;
    }

    setStep('review');
  };

  const handleConfirm = async () => {
    if (isSubmittingRef.current) return;
    if (!selectedProduct || !isValidQty || !reason.trim()) return;
    isSubmittingRef.current = true;
    setLoading(true);
    setError(null);

    if (!clientRequestIdRef.current) {
      clientRequestIdRef.current = createClientRequestId();
    }

    try {
      await recordInventoryMovement({
        productId: selectedProduct.id,
        movementType: 'stock_in',
        quantityDelta: parsedQty,
        reason: reason.trim(),
        clientRequestId: clientRequestIdRef.current,
      });

      clientRequestIdRef.current = null;
      onSuccess?.(
        `Added ${parsedQty.toLocaleString('en-IN')} ${selectedProduct.stock_unit} to ${selectedProduct.name}.`
      );
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to add stock. Please try again.');
      setStep('edit');
    } finally {
      isSubmittingRef.current = false;
      setLoading(false);
    }
  };

  if (!open) return null;

  const resultingStock = selectedProduct ? selectedProduct.quantity + (isValidQty ? parsedQty : 0) : 0;

  return (
    <AnimatePresence>
      <motion.div
        key="stock-in-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 bg-black/50 z-50"
        onClick={() => !loading && onClose()}
        aria-hidden="true"
      />
      <motion.div
        key="stock-in-modal"
        id="stock-in-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="stock-in-modal-title"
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
              <div className="w-10 h-10 rounded-[12px] bg-[#F0FDF4] border border-[#BBF7D0] flex items-center justify-center shrink-0">
                <PackagePlus size={20} className="text-[#16A34A]" />
              </div>
              <div>
                <h3 id="stock-in-modal-title" className="text-[16px] font-bold text-[#0F172A]">
                  {step === 'review' ? 'Review Stock-In' : 'Add Stock'}
                </h3>
                <p className="text-[12px] text-[#6B7280]">
                  {step === 'review'
                    ? 'Verify details before recording movement'
                    : 'Record incoming inventory stock'}
                </p>
              </div>
            </div>
            <button
              id="stock-in-close-btn"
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
            <form id="stock-in-form" onSubmit={handleReview} noValidate>
              <div className="px-6 py-5 space-y-4">
                {/* Product selector */}
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="stock-in-product" className="text-[13px] font-semibold text-[#374151]">
                    Product <span className="text-[#DC2626]">*</span>
                  </label>
                  <CustomSelect
                    id="stock-in-product"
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

                {/* Current stock summary pill */}
                {selectedProduct && (
                  <div className="flex items-center justify-between bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] px-4 py-2.5 text-[13px]">
                    <span className="text-[#64748B] font-medium">Current Stock</span>
                    <span className="font-bold text-[#0F172A] tabular-nums">
                      {selectedProduct.quantity.toLocaleString('en-IN')} {selectedProduct.stock_unit}
                    </span>
                  </div>
                )}

                {/* Quantity */}
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="stock-in-quantity" className="text-[13px] font-semibold text-[#374151]">
                    Quantity to Add {selectedProduct ? `(${selectedProduct.stock_unit})` : ''}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    id="stock-in-quantity"
                    type="number"
                    min="1"
                    step="1"
                    placeholder="e.g. 50"
                    value={quantity}
                    onChange={(e) => {
                      setQuantity(e.target.value);
                      clientRequestIdRef.current = null;
                      setError(null);
                    }}
                    disabled={loading}
                    className="w-full h-11 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] px-4 text-[15px] text-[#111827] placeholder-[#9CA3AF] focus:outline-none focus:border-[#0F172A] focus:ring-2 focus:ring-[#0F172A]/10"
                  />
                </div>

                {/* Reason */}
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="stock-in-reason" className="text-[13px] font-semibold text-[#374151]">
                    Reason <span className="text-[#DC2626]">*</span>
                  </label>
                  <textarea
                    id="stock-in-reason"
                    rows={2}
                    placeholder="e.g. Supplier delivery #INV-402, Opening stock"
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
                  id="stock-in-review-btn"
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
                    <span className="text-[#64748B]">Quantity Adding</span>
                    <span className="font-bold text-[#16A34A] tabular-nums">
                      +{parsedQty.toLocaleString('en-IN')} {selectedProduct?.stock_unit}
                    </span>
                  </div>
                  <div className="pt-2.5 border-t border-[#E5E7EB] flex items-center justify-between text-[14px]">
                    <span className="font-semibold text-[#0F172A]">New Stock Balance</span>
                    <span className="font-bold text-[#0F172A] tabular-nums">
                      {resultingStock.toLocaleString('en-IN')} {selectedProduct?.stock_unit}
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
                  id="stock-in-confirm-btn"
                  type="button"
                  onClick={handleConfirm}
                  disabled={loading}
                  className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-[12px] text-[14px] font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] transition-colors disabled:opacity-60 shadow-sm"
                >
                  {loading ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      Recording…
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={16} />
                      Confirm Stock-In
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

export default StockInModal;
