import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  Printer,
  Pencil,
  IndianRupee,
  Ban,
  CheckCircle2,
  AlertCircle,
  Loader2,
  AlertTriangle,
  History,
  CreditCard,
  X,
  Lock,
  ShieldAlert,
} from 'lucide-react';
import AdminLayout from '../../../layouts/AdminLayout';
import InvoiceA4Preview from './InvoiceA4Preview';
import CustomSelect from '../inventory/CustomSelect';
import CustomDatePicker from '../inventory/CustomDatePicker';
import {
  INVOICE_STATUS_META,
  PAYMENT_STATUS_META,
  PAYMENT_METHODS,
  formatINR,
  formatDateIN,
  formatDateTimeIN,
  getTodayISODate,
  createClientRequestId,
} from './invoiceCalculations';
import {
  fetchInvoiceDetail,
  recordInvoicePayment,
  cancelInvoice,
} from './invoiceService';

const AUDIT_LABELS = {
  draft_created: 'Draft Created',
  draft_updated: 'Draft Updated',
  issued: 'Invoice Issued & Stock Deducted',
  payment_recorded: 'Payment Recorded',
  cancelled: 'Invoice Cancelled & Stock Restored',
};

const InvoiceDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();

  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);

  // Record Payment modal
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(getTodayISODate());
  const [payMethod, setPayMethod] = useState('Cash');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [payError, setPayError] = useState(null);
  const paySubmittingRef = useRef(false);
  const payRequestIdRef = useRef(null);

  // Cancel Invoice modal
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [confirmRestoreStock, setConfirmRestoreStock] = useState(false);
  const [cancelSubmitting, setCancelSubmitting] = useState(false);
  const [cancelError, setCancelError] = useState(null);
  const cancelSubmittingRef = useRef(false);
  const cancelRequestIdRef = useRef(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchInvoiceDetail(id);
      if (!data) {
        setError('Invoice not found.');
      } else {
        setDetail(data);
      }
    } catch (err) {
      setError(err.message || 'Failed to load invoice.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchInvoiceDetail(id);
        if (!cancelled) {
          if (!data) setError('Invoice not found.');
          else setDetail(data);
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message || 'Failed to load invoice.');
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  const handleOpenPaymentModal = () => {
    if (!detail?.invoice) return;
    setPayAmount(String(detail.invoice.outstanding_amount || ''));
    setPayDate(getTodayISODate());
    setPayMethod('Cash');
    setPayRef('');
    setPayNotes('');
    setPayError(null);
    payRequestIdRef.current = null;
    setShowPaymentModal(true);
  };

  const handleSubmitPayment = async (e) => {
    e.preventDefault();
    if (paySubmittingRef.current) return;

    const inv = detail?.invoice;
    if (!inv) return;

    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setPayError('Enter a valid payment amount greater than 0.');
      return;
    }
    if (amt > Number(inv.outstanding_amount)) {
      setPayError(
        `Payment exceeds remaining balance of ${formatINR(inv.outstanding_amount)}.`
      );
      return;
    }

    paySubmittingRef.current = true;
    setPaySubmitting(true);
    setPayError(null);

    if (!payRequestIdRef.current) {
      payRequestIdRef.current = createClientRequestId();
    }

    try {
      await recordInvoicePayment({
        invoiceId: inv.id,
        amount: amt,
        paymentDate: payDate || getTodayISODate(),
        paymentMethod: payMethod,
        referenceNumber: payRef,
        notes: payNotes,
        clientRequestId: payRequestIdRef.current,
      });
      payRequestIdRef.current = null;
      setShowPaymentModal(false);
      setToast(`Recorded ${formatINR(amt)} payment via ${payMethod}.`);
      await loadDetail();
    } catch (err) {
      setPayError(err.message || 'Failed to record payment.');
    } finally {
      paySubmittingRef.current = false;
      setPaySubmitting(false);
    }
  };

  const handleOpenCancelModal = () => {
    setCancelReason('');
    setConfirmRestoreStock(false);
    setCancelError(null);
    cancelRequestIdRef.current = null;
    setShowCancelModal(true);
  };

  const handleConfirmCancel = async (e) => {
    e.preventDefault();
    if (cancelSubmittingRef.current) return;
    const inv = detail?.invoice;
    if (!inv) return;

    if (!cancelReason.trim()) {
      setCancelError('A cancellation reason is mandatory.');
      return;
    }
    if (!confirmRestoreStock) {
      setCancelError('Please check the confirmation box to restore stock into inventory.');
      return;
    }

    cancelSubmittingRef.current = true;
    setCancelSubmitting(true);
    setCancelError(null);

    if (!cancelRequestIdRef.current) {
      cancelRequestIdRef.current = createClientRequestId();
    }

    try {
      await cancelInvoice({
        invoiceId: inv.id,
        reason: cancelReason.trim(),
        confirmRestoreStock: true,
        cancelRequestId: cancelRequestIdRef.current,
      });
      cancelRequestIdRef.current = null;
      setShowCancelModal(false);
      setToast(`Invoice ${inv.invoice_number} cancelled and stock restored.`);
      await loadDetail();
    } catch (err) {
      setCancelError(err.message || 'Failed to cancel invoice.');
    } finally {
      cancelSubmittingRef.current = false;
      setCancelSubmitting(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const invoice = detail?.invoice || null;
  const items = detail?.items || [];
  const payments = detail?.payments || [];
  const auditLogs = detail?.auditLogs || [];

  const statusMeta = invoice
    ? INVOICE_STATUS_META[invoice.status] || INVOICE_STATUS_META.draft
    : null;
  const payMeta = invoice
    ? PAYMENT_STATUS_META[invoice.payment_status] || PAYMENT_STATUS_META.unpaid
    : null;

  return (
    <AdminLayout pageTitle={invoice?.invoice_number || 'Invoice Detail'}>
      {/* Toolbar (hidden in print) */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/admin/invoices')}
            className="w-10 h-10 rounded-[12px] bg-white border border-[#E5E7EB] flex items-center justify-center text-[#0F172A] hover:bg-[#F8FAFC]"
            aria-label="Back to Invoices"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[20px] sm:text-[24px] font-heading font-bold text-[#0F172A]">
                {invoice?.invoice_number || 'Draft Invoice'}
              </h2>
              {statusMeta && (
                <span
                  className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${statusMeta.badgeClass}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                  {statusMeta.label}
                </span>
              )}
              {invoice?.status === 'issued' && payMeta && (
                <span
                  className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${payMeta.badgeClass}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${payMeta.dotClass}`} />
                  {payMeta.label}
                </span>
              )}
            </div>
            <p className="text-[12px] text-[#64748B] mt-0.5">
              {invoice
                ? `${invoice.business_snapshot?.name || invoice.business_profiles?.name || ''} • ${formatDateIN(
                    invoice.invoice_date
                  )}`
                : 'Loading invoice…'}
            </p>
          </div>
        </div>

        {invoice && (
          <div className="flex flex-wrap items-center gap-2">
            {invoice.status === 'draft' && (
              <button
                type="button"
                onClick={() => navigate(`/admin/invoices/${invoice.id}/edit`)}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-[12px] bg-[#0F172A] text-white text-[13px] font-semibold hover:bg-[#1e293b]"
              >
                <Pencil size={15} />
                Edit / Issue Draft
              </button>
            )}
            {invoice.status === 'issued' && Number(invoice.outstanding_amount) > 0 && (
              <button
                id="detail-record-payment-btn"
                type="button"
                onClick={handleOpenPaymentModal}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-[12px] bg-[#16A34A] text-white text-[13px] font-semibold hover:bg-[#15803d] shadow-sm"
              >
                <IndianRupee size={15} />
                Record Payment
              </button>
            )}
            <button
              id="detail-print-pdf-btn"
              type="button"
              onClick={handlePrint}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-[12px] bg-white border border-[#E5E7EB] text-[#0F172A] text-[13px] font-semibold hover:bg-[#F8FAFC]"
            >
              <Printer size={15} />
              Print / Save PDF
            </button>
            {invoice.status === 'issued' && (
              <button
                id="detail-cancel-invoice-btn"
                type="button"
                onClick={handleOpenCancelModal}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[12px] bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] text-[13px] font-semibold hover:bg-[#FEE2E2]"
              >
                <Ban size={15} />
                Cancel Invoice
              </button>
            )}
          </div>
        )}
      </div>

      {/* Toast */}
      {toast && (
        <div className="no-print mb-4 flex items-center justify-between gap-2 bg-[#F0FDF4] border border-[#86EFAC] text-[#166534] rounded-[14px] px-4 py-3 text-[13px] font-semibold">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={17} />
            <span>{toast}</span>
          </div>
          <button type="button" onClick={() => setToast(null)} className="p-1">
            <X size={15} />
          </button>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-[16px] border border-[#E5E7EB] py-20 flex flex-col items-center justify-center gap-3">
          <Loader2 size={28} className="animate-spin text-[#0F172A]" />
          <p className="text-[13px] text-[#64748B]">Loading invoice details…</p>
        </div>
      ) : error ? (
        <div className="bg-white rounded-[16px] border border-[#FECACA] p-8 text-center">
          <AlertTriangle size={28} className="text-[#DC2626] mx-auto mb-2" />
          <p className="text-[15px] font-bold text-[#0F172A]">{error}</p>
          <button
            type="button"
            onClick={() => navigate('/admin/invoices')}
            className="mt-4 px-4 py-2 rounded-[10px] bg-[#0F172A] text-white text-[13px] font-semibold"
          >
            Back to Invoices
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Canonical A4 Sheet (Print Target) */}
          <div className="xl:col-span-8 invoice-print-shell">
            <div className="no-print mb-2 flex items-center justify-between text-[12px] text-[#64748B]">
              <span className="inline-flex items-center gap-1.5">
                {invoice.status !== 'draft' && <Lock size={13} className="text-[#0F172A]" />}
                {invoice.status === 'draft'
                  ? 'Draft preview — edit before issuing'
                  : 'Immutable snapshot preserved at issuance'}
              </span>
              <span className="font-mono">A4 • 210 × 297 mm</span>
            </div>
            <div className="bg-[#E2E8F0]/60 rounded-[16px] p-2 sm:p-4 invoice-preview-viewport">
              <InvoiceA4Preview
                invoice={invoice}
                items={items}
                business={invoice.business_snapshot || invoice.business_profiles}
                theme={invoice.theme_snapshot || invoice.invoice_themes}
                responsiveScale
              />
            </div>
          </div>

          {/* Right Sidebar: Payments & Audit Log (hidden on print) */}
          <div className="no-print xl:col-span-4 space-y-4">
            {/* Cancellation Banner */}
            {invoice.status === 'cancelled' && (
              <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-[16px] p-4 space-y-1.5">
                <p className="text-[13px] font-bold text-[#991B1B] flex items-center gap-1.5">
                  <ShieldAlert size={16} />
                  Invoice Cancelled
                </p>
                <p className="text-[12px] text-[#7F1D1D]">
                  <span className="font-semibold">Reason:</span> {invoice.cancellation_reason}
                </p>
                <p className="text-[11px] text-[#991B1B]">
                  Cancelled on {formatDateTimeIN(invoice.cancelled_at)} • Stock restored:{' '}
                  {invoice.stock_restored ? 'Yes' : 'No'}
                </p>
                {Number(invoice.amount_received) > 0 && (
                  <p className="text-[11px] font-semibold text-[#991B1B] pt-1 border-t border-[#FECACA]">
                    Note: {formatINR(invoice.amount_received)} was received prior to cancellation.
                  </p>
                )}
              </div>
            )}

            {/* Payment Summary & History */}
            <div className="bg-white rounded-[16px] border border-[#E5E7EB] p-4 sm:p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-bold text-[#0F172A] flex items-center gap-2">
                  <CreditCard size={16} />
                  Payment History
                </h3>
                {invoice.status === 'issued' && Number(invoice.outstanding_amount) > 0 && (
                  <button
                    type="button"
                    onClick={handleOpenPaymentModal}
                    className="text-[12px] font-semibold text-[#16A34A] hover:underline"
                  >
                    + Add Payment
                  </button>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] p-3 text-center">
                <div>
                  <p className="text-[10px] font-semibold uppercase text-[#64748B]">Total</p>
                  <p className="text-[13px] font-bold text-[#0F172A] tabular-nums mt-0.5">
                    {formatINR(invoice.total_amount)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase text-[#64748B]">Received</p>
                  <p className="text-[13px] font-bold text-[#16A34A] tabular-nums mt-0.5">
                    {formatINR(invoice.amount_received)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase text-[#64748B]">Due</p>
                  <p className="text-[13px] font-bold text-[#DC2626] tabular-nums mt-0.5">
                    {formatINR(invoice.outstanding_amount)}
                  </p>
                </div>
              </div>

              {payments.length === 0 ? (
                <p className="text-[12px] text-[#64748B] text-center py-4">
                  {invoice.status === 'draft'
                    ? 'Issue this invoice before recording payments.'
                    : 'No payments recorded yet.'}
                </p>
              ) : (
                <div className="divide-y divide-[#F1F5F9]">
                  {payments.map((p) => (
                    <div key={p.id} className="py-2.5 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-bold text-[#0F172A] tabular-nums">
                          {formatINR(p.amount)}
                        </span>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#F1F5F9] text-[#334155]">
                          {p.payment_method}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#64748B]">
                        {formatDateIN(p.payment_date)}
                        {p.reference_number && ` • Ref: ${p.reference_number}`}
                      </p>
                      {p.notes && <p className="text-[11px] text-[#475569]">{p.notes}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Audit Trail */}
            <div className="bg-white rounded-[16px] border border-[#E5E7EB] p-4 sm:p-5 shadow-sm space-y-3">
              <h3 className="text-[14px] font-bold text-[#0F172A] flex items-center gap-2">
                <History size={16} />
                Audit History
              </h3>
              {auditLogs.length === 0 ? (
                <p className="text-[12px] text-[#64748B]">No audit entries yet.</p>
              ) : (
                <div className="space-y-3">
                  {auditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="pl-3 border-l-2 border-[#E2E8F0] space-y-0.5"
                    >
                      <p className="text-[12px] font-bold text-[#0F172A]">
                        {AUDIT_LABELS[log.action] || log.action}
                      </p>
                      <p className="text-[11px] text-[#64748B]">
                        {formatDateTimeIN(log.created_at)}
                      </p>
                      {log.details?.reason && (
                        <p className="text-[11px] text-[#DC2626]">Reason: {log.details.reason}</p>
                      )}
                      {log.details?.amount !== undefined && log.action === 'payment_recorded' && (
                        <p className="text-[11px] text-[#16A34A]">
                          {formatINR(log.details.amount)} via {log.details.payment_method}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      <AnimatePresence>
        {showPaymentModal && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => !paySubmitting && setShowPaymentModal(false)}
              className="fixed inset-0 bg-black/50 z-50 no-print"
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 pointer-events-none no-print"
            >
              <form
                onSubmit={handleSubmitPayment}
                className="bg-white rounded-t-[24px] sm:rounded-[20px] border border-[#E5E7EB] shadow-xl w-full max-w-[460px] max-h-[90vh] overflow-y-auto pointer-events-auto"
              >
                <div className="px-6 pt-5 pb-4 border-b border-[#F1F5F9] flex items-start justify-between">
                  <div>
                    <h3 className="text-[16px] font-bold text-[#0F172A]">Record Payment</h3>
                    <p className="text-[12px] text-[#64748B]">
                      Remaining balance:{' '}
                      <span className="font-bold text-[#DC2626]">
                        {formatINR(invoice?.outstanding_amount)}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={paySubmitting}
                    onClick={() => setShowPaymentModal(false)}
                    className="p-1.5 rounded-[8px] text-[#64748B] hover:bg-[#F1F5F9]"
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className="p-6 space-y-3.5">
                  {payError && (
                    <div
                      role="alert"
                      className="flex items-center gap-2 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-[10px] px-3 py-2 text-[12px] font-medium"
                    >
                      <AlertCircle size={15} className="shrink-0" />
                      <span>{payError}</span>
                    </div>
                  )}

                  <div>
                    <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                      Amount (₹) *
                    </label>
                    <input
                      id="payment-amount-input"
                      type="number"
                      min="0.01"
                      max={invoice?.outstanding_amount}
                      step="0.01"
                      value={payAmount}
                      onChange={(e) => {
                        setPayAmount(e.target.value);
                        payRequestIdRef.current = null;
                      }}
                      className="w-full h-11 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] px-3 text-[14px] font-bold tabular-nums focus:outline-none focus:border-[#0F172A]"
                      required
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                        Payment Date *
                      </label>
                      <CustomDatePicker
                        id="payment-date-picker"
                        value={payDate}
                        onChange={setPayDate}
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                        Method *
                      </label>
                      <CustomSelect
                        id="payment-method-select"
                        value={payMethod}
                        onChange={(val) => {
                          setPayMethod(val);
                          payRequestIdRef.current = null;
                        }}
                        options={PAYMENT_METHODS.map((m) => ({ value: m, label: m }))}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                      Reference Number (Optional)
                    </label>
                    <input
                      id="payment-ref-input"
                      type="text"
                      value={payRef}
                      onChange={(e) => setPayRef(e.target.value)}
                      placeholder="UTR / Cheque # / Transaction ID"
                      className="w-full h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 text-[13px] focus:outline-none focus:border-[#0F172A]"
                    />
                  </div>

                  <div>
                    <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                      Notes (Optional)
                    </label>
                    <textarea
                      rows={2}
                      value={payNotes}
                      onChange={(e) => setPayNotes(e.target.value)}
                      className="w-full bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] p-3 text-[13px] focus:outline-none focus:border-[#0F172A]"
                    />
                  </div>
                </div>

                <div className="px-6 py-4 border-t border-[#F1F5F9] bg-[#F8FAFC] flex justify-end gap-2.5">
                  <button
                    type="button"
                    disabled={paySubmitting}
                    onClick={() => setShowPaymentModal(false)}
                    className="h-10 px-4 rounded-[10px] border border-[#E5E7EB] bg-white text-[13px] font-semibold text-[#374151]"
                  >
                    Cancel
                  </button>
                  <button
                    id="submit-payment-btn"
                    type="submit"
                    disabled={paySubmitting}
                    className="h-10 px-5 rounded-[10px] bg-[#16A34A] text-white text-[13px] font-semibold hover:bg-[#15803d] inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {paySubmitting && <Loader2 size={14} className="animate-spin" />}
                    Save Payment
                  </button>
                </div>
              </form>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Cancel Invoice Modal */}
      <AnimatePresence>
        {showCancelModal && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => !cancelSubmitting && setShowCancelModal(false)}
              className="fixed inset-0 bg-black/55 z-50 no-print"
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 pointer-events-none no-print"
            >
              <form
                onSubmit={handleConfirmCancel}
                className="bg-white rounded-t-[24px] sm:rounded-[20px] border border-[#E5E7EB] shadow-xl w-full max-w-[500px] max-h-[90vh] overflow-y-auto pointer-events-auto"
              >
                <div className="px-6 pt-5 pb-4 border-b border-[#F1F5F9] flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-[12px] bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-center shrink-0">
                      <Ban size={20} className="text-[#DC2626]" />
                    </div>
                    <div>
                      <h3 className="text-[16px] font-bold text-[#0F172A]">
                        Cancel Invoice {invoice?.invoice_number}
                      </h3>
                      <p className="text-[12px] text-[#64748B]">
                        Creates compensating inventory movements to restore stock
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={cancelSubmitting}
                    onClick={() => setShowCancelModal(false)}
                    className="p-1.5 rounded-[8px] text-[#64748B] hover:bg-[#F1F5F9]"
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className="p-6 space-y-4">
                  {cancelError && (
                    <div
                      role="alert"
                      className="flex items-center gap-2 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-[10px] px-3 py-2 text-[12px] font-medium"
                    >
                      <AlertCircle size={15} className="shrink-0" />
                      <span>{cancelError}</span>
                    </div>
                  )}

                  <div>
                    <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                      Cancellation Reason *
                    </label>
                    <textarea
                      id="cancel-reason-input"
                      rows={3}
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder="Explain why this issued invoice is being cancelled…"
                      className="w-full bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] p-3 text-[13px] focus:outline-none focus:border-[#0F172A]"
                      required
                    />
                  </div>

                  <div>
                    <p className="text-[12px] font-bold text-[#0F172A] mb-1.5">
                      Stock quantities to restore:
                    </p>
                    <div className="border border-[#E5E7EB] rounded-[12px] divide-y divide-[#F1F5F9] max-h-40 overflow-y-auto">
                      {items.map((it) => (
                        <div
                          key={it.id}
                          className="px-3.5 py-2 flex items-center justify-between text-[12px]"
                        >
                          <span className="font-medium text-[#0F172A] truncate">
                            {it.product_name_snapshot}
                          </span>
                          <span className="font-mono font-bold text-[#16A34A] shrink-0">
                            +{it.quantity} {it.stock_unit_snapshot}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <label className="flex items-start gap-2.5 p-3 rounded-[12px] bg-[#FFFBEB] border border-[#FDE68A] text-[12px] text-[#92400E] cursor-pointer">
                    <input
                      id="cancel-confirm-restore-checkbox"
                      type="checkbox"
                      checked={confirmRestoreStock}
                      onChange={(e) => setConfirmRestoreStock(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-[#D97706] accent-[#DC2626]"
                    />
                    <span className="font-semibold leading-snug">
                      I confirm cancelling this issued invoice and restoring the deducted stock
                      quantities back into inventory.
                    </span>
                  </label>
                </div>

                <div className="px-6 py-4 border-t border-[#F1F5F9] bg-[#F8FAFC] flex justify-end gap-2.5">
                  <button
                    type="button"
                    disabled={cancelSubmitting}
                    onClick={() => setShowCancelModal(false)}
                    className="h-10 px-4 rounded-[10px] border border-[#E5E7EB] bg-white text-[13px] font-semibold text-[#374151]"
                  >
                    Keep Invoice
                  </button>
                  <button
                    id="confirm-cancel-invoice-btn"
                    type="submit"
                    disabled={cancelSubmitting || !confirmRestoreStock}
                    className="h-10 px-5 rounded-[10px] bg-[#DC2626] text-white text-[13px] font-semibold hover:bg-[#b91c1c] inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {cancelSubmitting && <Loader2 size={14} className="animate-spin" />}
                    Confirm Cancellation
                  </button>
                </div>
              </form>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </AdminLayout>
  );
};

export default InvoiceDetail;
