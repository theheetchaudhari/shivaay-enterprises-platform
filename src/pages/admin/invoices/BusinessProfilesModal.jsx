import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Building2,
  ShieldAlert,
  Lock,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Save,
} from 'lucide-react';
import { updateBusinessProfile } from './invoiceService';

const BusinessProfilesModal = ({ open, businesses = [], onClose, onSaved }) => {
  const [selectedId, setSelectedId] = useState(businesses[0]?.id || '');
  const activeBiz = businesses.find((b) => b.id === selectedId) || businesses[0] || null;

  const [form, setForm] = useState(() => (activeBiz ? { ...activeBiz } : {}));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const handleSelectTab = (biz) => {
    setSelectedId(biz.id);
    setForm({ ...biz });
    setError(null);
    setSuccess(null);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!activeBiz) return;
    if (!form.name?.trim() || !form.legal_name?.trim()) {
      setError('Business name and legal name are required.');
      return;
    }

    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const updated = await updateBusinessProfile(activeBiz.id, form);
      setForm({ ...updated });
      setSuccess(`Updated ${updated.name} profile.`);
      onSaved?.();
    } catch (err) {
      setError(err.message || 'Failed to update business profile.');
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  const isShivaay = activeBiz?.code === 'shivaay_enterprise';

  return (
    <AnimatePresence>
      <motion.div
        key="biz-modal-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-black/50 z-50"
        onClick={() => !saving && onClose()}
        aria-hidden="true"
      />
      <motion.div
        key="biz-modal"
        id="business-profiles-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="business-profiles-title"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 20 }}
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 pointer-events-none"
      >
        <div className="bg-white rounded-t-[24px] sm:rounded-[20px] border border-[#E5E7EB] shadow-xl w-full max-w-[680px] max-h-[92vh] flex flex-col overflow-hidden pointer-events-auto">
          {/* Header */}
          <div className="flex items-start justify-between px-6 pt-5 pb-4 border-b border-[#F1F5F9] shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-[12px] bg-[#0F172A] flex items-center justify-center shrink-0">
                <Building2 size={20} className="text-white" />
              </div>
              <div>
                <h3 id="business-profiles-title" className="text-[16px] font-bold text-[#0F172A]">
                  Business Profiles &amp; Tax Settings
                </h3>
                <p className="text-[12px] text-[#6B7280]">
                  Configure seller details for Shivaay Enterprise and Siddhi Insulation
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => !saving && onClose()}
              className="p-2 rounded-[10px] text-[#6B7280] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
              aria-label="Close business profiles"
            >
              <X size={18} />
            </button>
          </div>

          {/* Profile Switcher */}
          <div className="px-6 pt-4 grid grid-cols-2 gap-2.5 shrink-0">
            {businesses.map((biz) => {
              const selected = biz.id === (activeBiz?.id || '');
              return (
                <button
                  key={biz.id}
                  type="button"
                  onClick={() => handleSelectTab(biz)}
                  className={`p-3 rounded-[12px] border text-left transition-all ${
                    selected
                      ? 'bg-[#0F172A] text-white border-[#0F172A]'
                      : 'bg-[#F8FAFC] text-[#0F172A] border-[#E5E7EB] hover:bg-[#F1F5F9]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-bold truncate">{biz.name}</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/15">
                      {biz.invoice_prefix}
                    </span>
                  </div>
                  <p className={`text-[11px] mt-0.5 ${selected ? 'text-white/75' : 'text-[#64748B]'}`}>
                    {biz.code === 'shivaay_enterprise'
                      ? 'Unregistered • Commercial Receipts'
                      : 'GST Profile • Tax Issuance Disabled'}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Form Body */}
          <form onSubmit={handleSave} className="p-6 overflow-y-auto space-y-4">
            {/* Legal & GST Compliance Notice */}
            <div
              className={`rounded-[12px] border p-3.5 flex items-start gap-2.5 text-[12px] ${
                isShivaay
                  ? 'bg-[#F8FAFC] border-[#E2E8F0] text-[#334155]'
                  : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
              }`}
            >
              {isShivaay ? (
                <Lock size={16} className="shrink-0 mt-0.5 text-[#0F172A]" />
              ) : (
                <ShieldAlert size={16} className="shrink-0 mt-0.5 text-[#D97706]" />
              )}
              <div>
                <p className="font-bold">
                  {isShivaay
                    ? 'Shivaay Enterprise — Unregistered Commercial Profile'
                    : 'Siddhi Insulation — GST Issuance Locked in V1'}
                </p>
                <p className="mt-0.5 leading-relaxed">
                  {isShivaay
                    ? 'Issues normal commercial sale receipts without GST. GST cannot be charged on Shivaay Enterprise invoices.'
                    : 'GST configuration fields can be saved here, but GST tax issuance remains disabled until the owner confirms the legally correct supplier and tax arrangement with their accountant.'}
                </p>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-center gap-2 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-[10px] px-3.5 py-2.5 text-[12px] font-medium"
              >
                <AlertCircle size={15} className="shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {success && (
              <div className="flex items-center gap-2 bg-[#F0FDF4] border border-[#86EFAC] text-[#166534] rounded-[10px] px-3.5 py-2.5 text-[12px] font-semibold">
                <CheckCircle2 size={15} className="shrink-0" />
                <span>{success}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                  Display Name *
                </label>
                <input
                  type="text"
                  value={form.name || ''}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  className="w-full h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 text-[13px] focus:outline-none focus:border-[#0F172A]"
                  required
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                  Legal Name *
                </label>
                <input
                  type="text"
                  value={form.legal_name || ''}
                  onChange={(e) => setForm((p) => ({ ...p, legal_name: e.target.value }))}
                  className="w-full h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 text-[13px] focus:outline-none focus:border-[#0F172A]"
                  required
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                  Tagline
                </label>
                <input
                  type="text"
                  value={form.tagline || ''}
                  onChange={(e) => setForm((p) => ({ ...p, tagline: e.target.value }))}
                  className="w-full h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 text-[13px] focus:outline-none focus:border-[#0F172A]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                  Phone
                </label>
                <input
                  type="text"
                  value={form.phone || ''}
                  onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                  className="w-full h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 text-[13px] focus:outline-none focus:border-[#0F172A]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                  Email
                </label>
                <input
                  type="email"
                  value={form.email || ''}
                  onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                  className="w-full h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 text-[13px] focus:outline-none focus:border-[#0F172A]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                  Address Line 1
                </label>
                <input
                  type="text"
                  value={form.address_line1 || ''}
                  onChange={(e) => setForm((p) => ({ ...p, address_line1: e.target.value }))}
                  className="w-full h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 text-[13px] focus:outline-none focus:border-[#0F172A]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                  City / State / Pincode
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  <input
                    type="text"
                    placeholder="City"
                    value={form.city || ''}
                    onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))}
                    className="h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-2.5 text-[12px] focus:outline-none focus:border-[#0F172A]"
                  />
                  <input
                    type="text"
                    placeholder="State"
                    value={form.state || ''}
                    onChange={(e) => setForm((p) => ({ ...p, state: e.target.value }))}
                    className="h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-2.5 text-[12px] focus:outline-none focus:border-[#0F172A]"
                  />
                  <input
                    type="text"
                    placeholder="Pin"
                    value={form.pincode || ''}
                    onChange={(e) => setForm((p) => ({ ...p, pincode: e.target.value }))}
                    className="h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-2.5 text-[12px] focus:outline-none focus:border-[#0F172A]"
                  />
                </div>
              </div>

              {!isShivaay && (
                <div>
                  <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                    GSTIN (Stored for future accountant activation)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 24XXXXX0000X1Z5"
                    value={form.gstin || ''}
                    onChange={(e) => setForm((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))}
                    className="w-full h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 font-mono text-[13px] focus:outline-none focus:border-[#0F172A]"
                  />
                </div>
              )}

              <div>
                <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                  PAN
                </label>
                <input
                  type="text"
                  value={form.pan || ''}
                  onChange={(e) => setForm((p) => ({ ...p, pan: e.target.value.toUpperCase() }))}
                  className="w-full h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 font-mono text-[13px] focus:outline-none focus:border-[#0F172A]"
                />
              </div>
            </div>

            {/* Bank & UPI */}
            <div className="pt-3 border-t border-[#F1F5F9]">
              <p className="text-[12px] font-bold uppercase tracking-wider text-[#64748B] mb-2.5">
                Bank &amp; UPI Payment Details
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  placeholder="Account Holder Name"
                  value={form.bank_account_name || ''}
                  onChange={(e) => setForm((p) => ({ ...p, bank_account_name: e.target.value }))}
                  className="h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 text-[13px] focus:outline-none focus:border-[#0F172A]"
                />
                <input
                  type="text"
                  placeholder="Bank Name"
                  value={form.bank_name || ''}
                  onChange={(e) => setForm((p) => ({ ...p, bank_name: e.target.value }))}
                  className="h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 text-[13px] focus:outline-none focus:border-[#0F172A]"
                />
                <input
                  type="text"
                  placeholder="Account Number"
                  value={form.bank_account_number || ''}
                  onChange={(e) => setForm((p) => ({ ...p, bank_account_number: e.target.value }))}
                  className="h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 font-mono text-[13px] focus:outline-none focus:border-[#0F172A]"
                />
                <input
                  type="text"
                  placeholder="IFSC Code"
                  value={form.bank_ifsc || ''}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, bank_ifsc: e.target.value.toUpperCase() }))
                  }
                  className="h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 font-mono text-[13px] focus:outline-none focus:border-[#0F172A]"
                />
                <input
                  type="text"
                  placeholder="UPI ID (e.g. business@upi)"
                  value={form.upi_id || ''}
                  onChange={(e) => setForm((p) => ({ ...p, upi_id: e.target.value }))}
                  className="sm:col-span-2 h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 font-mono text-[13px] focus:outline-none focus:border-[#0F172A]"
                />
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="h-10 px-4 rounded-[10px] border border-[#E5E7EB] text-[13px] font-semibold text-[#374151] hover:bg-[#F8FAFC]"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-10 px-4 rounded-[10px] bg-[#0F172A] text-white text-[13px] font-semibold hover:bg-[#1e293b] inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                Save Profile
              </button>
            </div>
          </form>
        </div>
      </motion.div>
    </AnimatePresence>
  );
};

export default BusinessProfilesModal;
