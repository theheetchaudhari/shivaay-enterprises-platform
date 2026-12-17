import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  FileText,
  IndianRupee,
  CheckCircle2,
  Clock,
  Plus,
  Palette,
  Building2,
  Search,
  RefreshCw,
  Eye,
  Pencil,
  Trash2,
  Loader2,
  AlertTriangle,
  Calendar,
  X,
} from 'lucide-react';
import AdminLayout from '../../../layouts/AdminLayout';
import CustomSelect from '../inventory/CustomSelect';
import CustomDatePicker from '../inventory/CustomDatePicker';
import BusinessProfilesModal from './BusinessProfilesModal';
import {
  INVOICE_STATUS_META,
  PAYMENT_STATUS_META,
  formatINR,
  formatDateIN,
  computeInvoiceDashboardMetrics,
  computeMonthlySalesSummary,
} from './invoiceCalculations';
import {
  fetchInvoices,
  fetchBusinessProfiles,
  deleteInvoiceDraft,
} from './invoiceService';

const fadeUp = {
  hidden: { opacity: 0, y: 16 },
  visible: (i = 0) => ({
    opacity: 1,
    y: 0,
    transition: { duration: 0.28, delay: Math.min(i * 0.05, 0.25), ease: 'easeOut' },
  }),
};

function KPICard({ id, label, value, note, icon: Icon, iconBg, iconColor, valueColor = 'text-[#0F172A]', index }) {
  return (
    <motion.div
      id={id}
      variants={fadeUp}
      custom={index}
      initial="hidden"
      animate="visible"
      className="bg-white rounded-[14px] sm:rounded-[16px] border border-[#E5E7EB] p-3.5 sm:p-5 shadow-sm hover:shadow-md transition-shadow duration-200 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-3"
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-1.5 mb-1">
          <p className="text-[11px] sm:text-[13px] font-semibold sm:font-medium text-[#6B7280] leading-tight">
            {label}
          </p>
          <div className={`sm:hidden w-7 h-7 rounded-[8px] ${iconBg} flex items-center justify-center shrink-0`}>
            <Icon size={14} className={iconColor} />
          </div>
        </div>
        <p className={`text-[18px] sm:text-[26px] font-bold leading-tight tabular-nums break-words ${valueColor}`}>
          {value}
        </p>
        <p className="text-[11px] sm:text-[12px] text-[#64748B] mt-1 leading-snug line-clamp-2">
          {note}
        </p>
      </div>
      <div className={`hidden sm:flex w-11 h-11 rounded-[12px] ${iconBg} items-center justify-center shrink-0`}>
        <Icon size={21} className={iconColor} />
      </div>
    </motion.div>
  );
}

function StatusPill({ status }) {
  const meta = INVOICE_STATUS_META[status] || INVOICE_STATUS_META.draft;
  return (
    <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full whitespace-nowrap ${meta.badgeClass}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
      {meta.label}
    </span>
  );
}

function PaymentPill({ invoice }) {
  if (invoice.status === 'draft') {
    return <span className="text-[11px] font-medium text-[#94A3B8]">—</span>;
  }
  if (invoice.status === 'cancelled') {
    return (
      <span className="inline-flex items-center text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#F1F5F9] text-[#64748B]">
        Voided
      </span>
    );
  }
  const meta = PAYMENT_STATUS_META[invoice.payment_status] || PAYMENT_STATUS_META.unpaid;
  return (
    <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full whitespace-nowrap ${meta.badgeClass}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
      {meta.label}
    </span>
  );
}

const InvoiceDashboard = () => {
  const navigate = useNavigate();

  const [invoices, setInvoices] = useState([]);
  const [businesses, setBusinesses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // all | issued | draft | cancelled
  const [paymentFilter, setPaymentFilter] = useState('all'); // all | unpaid | partial | paid
  const [businessFilter, setBusinessFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [showBusinessModal, setShowBusinessModal] = useState(false);
  const [deletingDraftId, setDeletingDraftId] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [invList, bizList] = await Promise.all([
        fetchInvoices(),
        fetchBusinessProfiles(),
      ]);
      setInvoices(invList);
      setBusinesses(bizList);
    } catch (err) {
      setError(err.message || 'Failed to load invoices.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [invList, bizList] = await Promise.all([
          fetchInvoices(),
          fetchBusinessProfiles(),
        ]);
        if (!cancelled) {
          setInvoices(invList);
          setBusinesses(bizList);
          setError(null);
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message || 'Failed to load invoices.');
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const metrics = useMemo(() => computeInvoiceDashboardMetrics(invoices), [invoices]);
  const monthlySummary = useMemo(() => computeMonthlySalesSummary(invoices), [invoices]);

  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (statusFilter !== 'all' && inv.status !== statusFilter) return false;
      if (paymentFilter !== 'all') {
        if (inv.status !== 'issued' || inv.payment_status !== paymentFilter) return false;
      }
      if (businessFilter !== 'all' && inv.business_profile_id !== businessFilter) return false;
      if (dateFrom && inv.invoice_date < dateFrom) return false;
      if (dateTo && inv.invoice_date > dateTo) return false;

      if (q) {
        const num = (inv.invoice_number || '').toLowerCase();
        const name = (inv.customer_name || '').toLowerCase();
        const phone = (inv.customer_phone || '').toLowerCase();
        if (!num.includes(q) && !name.includes(q) && !phone.includes(q)) return false;
      }
      return true;
    });
  }, [invoices, searchQuery, statusFilter, paymentFilter, businessFilter, dateFrom, dateTo]);

  const recentInvoices = useMemo(() => invoices.slice(0, 5), [invoices]);

  const hasFilters = Boolean(
    searchQuery.trim() ||
      statusFilter !== 'all' ||
      paymentFilter !== 'all' ||
      businessFilter !== 'all' ||
      dateFrom ||
      dateTo
  );

  const handleClearFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setPaymentFilter('all');
    setBusinessFilter('all');
    setDateFrom('');
    setDateTo('');
  };

  const handleDeleteDraft = async (inv) => {
    if (inv.status !== 'draft') return;
    if (!window.confirm(`Delete draft invoice for "${inv.customer_name}"?`)) return;
    setDeletingDraftId(inv.id);
    try {
      await deleteInvoiceDraft(inv.id);
      await loadData();
    } catch (err) {
      setError(err.message || 'Failed to delete draft.');
    } finally {
      setDeletingDraftId(null);
    }
  };

  const maxMonthlySales = useMemo(() => {
    if (monthlySummary.length === 0) return 1;
    return Math.max(...monthlySummary.map((m) => m.totalSales), 1);
  }, [monthlySummary]);

  return (
    <AdminLayout pageTitle="Invoices">
      {/* Header */}
      <motion.div
        id="admin-invoices-header"
        variants={fadeUp}
        initial="hidden"
        animate="visible"
        custom={0}
        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4 mb-5"
      >
        <div>
          <p className="text-[11px] sm:text-[13px] font-semibold uppercase tracking-widest text-[#6B7280] mb-0.5">
            Billing &amp; Receivables
          </p>
          <h2 className="text-[20px] sm:text-[26px] font-heading font-bold text-[#0F172A] leading-tight">
            Invoice Management
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            id="invoices-business-profiles-btn"
            type="button"
            onClick={() => setShowBusinessModal(true)}
            disabled={loading}
            className="min-h-[40px] sm:min-h-[44px] inline-flex items-center gap-1.5 bg-white text-[#0F172A] border border-[#E5E7EB] px-3 sm:px-4 py-2 rounded-[12px] text-[13px] font-semibold hover:bg-[#F8FAFC] transition-colors disabled:opacity-50"
          >
            <Building2 size={15} />
            <span className="hidden sm:inline">Business Profiles</span>
            <span className="sm:hidden">Profiles</span>
          </button>
          <button
            id="invoices-design-studio-btn"
            type="button"
            onClick={() => navigate('/admin/invoices/studio')}
            className="min-h-[40px] sm:min-h-[44px] inline-flex items-center gap-1.5 bg-white text-[#0F172A] border border-[#E5E7EB] px-3 sm:px-4 py-2 rounded-[12px] text-[13px] font-semibold hover:bg-[#F8FAFC] transition-colors"
          >
            <Palette size={15} />
            <span>Design Studio</span>
          </button>
          <button
            id="invoices-create-btn"
            type="button"
            onClick={() => navigate('/admin/invoices/new')}
            className="min-h-[40px] sm:min-h-[44px] inline-flex items-center gap-1.5 bg-[#DC2626] text-white px-4 py-2 rounded-[12px] text-[13px] sm:text-[14px] font-semibold hover:bg-[#b91c1c] active:scale-[0.98] transition-all shadow-sm"
          >
            <Plus size={16} />
            Create Invoice
          </button>
        </div>
      </motion.div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-4 mb-5">
        <KPICard
          id="inv-kpi-total"
          label="Total Invoices"
          value={loading ? '…' : error ? '—' : metrics.issuedCount.toLocaleString('en-IN')}
          note={
            loading
              ? 'Loading invoice count…'
              : `${metrics.draftCount} draft(s) • ${metrics.cancelledCount} cancelled`
          }
          icon={FileText}
          iconBg="bg-[#EFF6FF]"
          iconColor="text-[#2563EB]"
          index={1}
        />
        <KPICard
          id="inv-kpi-sales"
          label="Total Sales"
          value={loading ? '…' : error ? '—' : formatINR(metrics.totalSales)}
          note="Across active issued invoices"
          icon={IndianRupee}
          iconBg="bg-[#F1F5F9]"
          iconColor="text-[#0F172A]"
          index={2}
        />
        <KPICard
          id="inv-kpi-received"
          label="Amount Received"
          value={loading ? '…' : error ? '—' : formatINR(metrics.amountReceived)}
          note={`${metrics.paidCount} paid • ${metrics.partialCount} partial`}
          valueColor="text-[#16A34A]"
          icon={CheckCircle2}
          iconBg="bg-[#F0FDF4]"
          iconColor="text-[#16A34A]"
          index={3}
        />
        <KPICard
          id="inv-kpi-outstanding"
          label="Outstanding Amount"
          value={loading ? '…' : error ? '—' : formatINR(metrics.outstandingAmount)}
          note={`${metrics.unpaidCount + metrics.partialCount} invoice(s) with balance due`}
          valueColor={metrics.outstandingAmount > 0 ? 'text-[#DC2626]' : 'text-[#0F172A]'}
          icon={Clock}
          iconBg="bg-[#FEF2F2]"
          iconColor="text-[#DC2626]"
          index={4}
        />
      </div>

      {/* Monthly Sales Summary + Recent Invoices */}
      {!loading && !error && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 mb-5">
          {/* Monthly Sales Summary */}
          <div className="lg:col-span-7 bg-white rounded-[16px] border border-[#E5E7EB] p-4 sm:p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3.5">
              <div>
                <h3 className="text-[15px] font-bold text-[#0F172A]">Monthly Sales Summary</h3>
                <p className="text-[12px] text-[#64748B]">Issued sales vs collections by month</p>
              </div>
              <Calendar size={16} className="text-[#64748B]" />
            </div>

            {monthlySummary.length === 0 ? (
              <p className="text-[13px] text-[#64748B] py-8 text-center">
                No issued invoices recorded yet. Monthly totals appear once invoices are issued.
              </p>
            ) : (
              <div className="space-y-3">
                {monthlySummary.slice(0, 6).map((m) => {
                  const pct = Math.max(4, Math.round((m.totalSales / maxMonthlySales) * 100));
                  return (
                    <div key={m.monthKey} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[12px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-bold text-[#0F172A] w-20 shrink-0">
                            {m.monthLabel}
                          </span>
                          <span className="text-[#64748B] text-[11px]">
                            {m.invoiceCount} inv.
                          </span>
                        </div>
                        <div className="flex items-center gap-3 tabular-nums text-right">
                          <span className="text-[#16A34A] font-medium hidden sm:inline">
                            Rcvd: {formatINR(m.amountReceived)}
                          </span>
                          <span className="font-bold text-[#0F172A]">
                            {formatINR(m.totalSales)}
                          </span>
                        </div>
                      </div>
                      <div className="h-2 rounded-full bg-[#F1F5F9] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0F172A] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Recent Invoices */}
          <div className="lg:col-span-5 bg-white rounded-[16px] border border-[#E5E7EB] p-4 sm:p-5 shadow-sm flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-[15px] font-bold text-[#0F172A]">Recent Invoices</h3>
                <p className="text-[12px] text-[#64748B]">Latest 5 drafts &amp; issued bills</p>
              </div>
            </div>

            {recentInvoices.length === 0 ? (
              <p className="text-[13px] text-[#64748B] py-8 text-center my-auto">
                No invoices yet. Click “Create Invoice” to start.
              </p>
            ) : (
              <div className="divide-y divide-[#F1F5F9]">
                {recentInvoices.map((inv) => (
                  <button
                    key={inv.id}
                    type="button"
                    onClick={() =>
                      navigate(
                        inv.status === 'draft'
                          ? `/admin/invoices/${inv.id}/edit`
                          : `/admin/invoices/${inv.id}`
                      )
                    }
                    className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F8FAFC] px-2 -mx-2 rounded-[10px] transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-bold text-[#0F172A] truncate">
                        {inv.invoice_number || 'Draft Invoice'}
                      </p>
                      <p className="text-[11px] text-[#64748B] truncate">
                        {inv.customer_name} • {formatDateIN(inv.invoice_date)}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[13px] font-bold text-[#0F172A] tabular-nums">
                        {formatINR(inv.total_amount)}
                      </p>
                      <StatusPill status={inv.status} />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Search & Filters */}
      <div className="bg-white rounded-[16px] border border-[#E5E7EB] p-3.5 sm:p-4 shadow-sm space-y-3 mb-4">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-2.5 sm:gap-3">
          <div className="relative lg:col-span-4">
            <Search
              size={15}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9CA3AF] pointer-events-none"
            />
            <input
              id="invoice-search-input"
              type="text"
              placeholder="Search invoice #, customer name, or phone…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-11 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] pl-10 pr-4 text-[13px] sm:text-[14px] text-[#111827] placeholder-[#9CA3AF] focus:outline-none focus:border-[#0F172A] focus:ring-2 focus:ring-[#0F172A]/10"
            />
          </div>

          <div className="lg:col-span-2">
            <CustomSelect
              id="invoice-payment-filter"
              value={paymentFilter}
              onChange={setPaymentFilter}
              ariaLabel="Filter by payment status"
              options={[
                { value: 'all', label: 'All Payments' },
                { value: 'unpaid', label: 'Unpaid' },
                { value: 'partial', label: 'Partially Paid' },
                { value: 'paid', label: 'Paid' },
              ]}
            />
          </div>

          <div className="lg:col-span-3">
            <CustomSelect
              id="invoice-business-filter"
              value={businessFilter}
              onChange={setBusinessFilter}
              ariaLabel="Filter by business profile"
              options={[
                { value: 'all', label: 'All Businesses' },
                ...businesses.map((b) => ({
                  value: b.id,
                  label: b.name,
                })),
              ]}
            />
          </div>

          <div className="grid grid-cols-2 gap-2 lg:col-span-3">
            <CustomDatePicker
              id="invoice-date-from"
              value={dateFrom}
              onChange={setDateFrom}
              maxDate={dateTo || undefined}
              placeholder="From date"
              ariaLabel="Invoice from date"
            />
            <CustomDatePicker
              id="invoice-date-to"
              value={dateTo}
              onChange={setDateTo}
              minDate={dateFrom || undefined}
              placeholder="To date"
              ariaLabel="Invoice to date"
              align="right"
            />
          </div>
        </div>

        {/* Status Chips + Refresh */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#F1F5F9]">
          <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {[
              { key: 'all', label: 'All', count: metrics.totalInvoices },
              { key: 'issued', label: 'Issued', count: metrics.issuedCount },
              { key: 'draft', label: 'Drafts', count: metrics.draftCount },
              { key: 'cancelled', label: 'Cancelled', count: metrics.cancelledCount },
            ].map((chip) => {
              const active = statusFilter === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => setStatusFilter(chip.key)}
                  className={`shrink-0 min-h-[32px] inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[12px] font-semibold transition-colors ${
                    active
                      ? 'bg-[#0F172A] text-white border-[#0F172A]'
                      : 'bg-[#F8FAFC] text-[#374151] border-[#E5E7EB] hover:bg-[#F1F5F9]'
                  }`}
                >
                  <span>{chip.label}</span>
                  <span
                    className={`px-1.5 rounded-full text-[11px] tabular-nums ${
                      active ? 'bg-white/20 text-white' : 'bg-black/5'
                    }`}
                  >
                    {loading ? '…' : chip.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            {hasFilters && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="min-h-[34px] inline-flex items-center gap-1 px-3 py-1 rounded-[10px] bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA] text-[12px] font-semibold hover:bg-[#FEE2E2]"
              >
                <X size={13} />
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-[10px] bg-[#F8FAFC] border border-[#E5E7EB] text-[12px] font-semibold text-[#374151] hover:bg-[#F1F5F9] disabled:opacity-50"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              Refresh
            </button>
          </div>
        </div>
      </div>

      {/* Invoices Listing */}
      {loading ? (
        <div className="bg-white rounded-[16px] border border-[#E5E7EB] py-16 flex flex-col items-center justify-center gap-3">
          <Loader2 size={28} className="animate-spin text-[#0F172A]" />
          <p className="text-[13px] text-[#64748B]">Loading invoices…</p>
        </div>
      ) : error ? (
        <div className="bg-white rounded-[16px] border border-[#FECACA] p-8 flex flex-col items-center text-center">
          <AlertTriangle size={28} className="text-[#DC2626] mb-2" />
          <p className="text-[15px] font-bold text-[#0F172A]">Unable to load invoices</p>
          <p className="text-[13px] text-[#64748B] mt-1 mb-4">{error}</p>
          <button
            type="button"
            onClick={loadData}
            className="px-4 py-2 rounded-[10px] bg-[#0F172A] text-white text-[13px] font-semibold"
          >
            Try Again
          </button>
        </div>
      ) : filteredInvoices.length === 0 ? (
        <div className="bg-white rounded-[16px] border border-[#E5E7EB] py-16 px-4 flex flex-col items-center text-center">
          <div className="w-14 h-14 rounded-full bg-[#F1F5F9] flex items-center justify-center mb-3">
            <FileText size={24} className="text-[#94A3B8]" />
          </div>
          <p className="text-[15px] font-bold text-[#0F172A]">
            {hasFilters ? 'No matching invoices' : 'No invoices created yet'}
          </p>
          <p className="text-[13px] text-[#64748B] mt-1 mb-4 max-w-sm">
            {hasFilters
              ? 'Try adjusting your search term, date range, or status filters.'
              : 'Create your first draft or issued invoice for Shivaay Enterprise or Siddhi Insulation.'}
          </p>
          {hasFilters ? (
            <button
              type="button"
              onClick={handleClearFilters}
              className="px-4 py-2 rounded-[10px] border border-[#E5E7EB] text-[13px] font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
            >
              Reset Filters
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigate('/admin/invoices/new')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[12px] bg-[#DC2626] text-white text-[13px] font-semibold hover:bg-[#b91c1c]"
            >
              <Plus size={15} />
              Create First Invoice
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block bg-white rounded-[16px] border border-[#E5E7EB] shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E5E7EB] text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                    <th className="py-3.5 px-4">Invoice #</th>
                    <th className="py-3.5 px-4">Business</th>
                    <th className="py-3.5 px-4">Customer</th>
                    <th className="py-3.5 px-4">Date</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4">Payment</th>
                    <th className="py-3.5 px-4 text-right">Total</th>
                    <th className="py-3.5 px-4 text-right">Balance</th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9] text-[13px]">
                  {filteredInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-[#F8FAFC] transition-colors">
                      <td className="py-3.5 px-4 font-mono font-bold text-[#0F172A] whitespace-nowrap">
                        {inv.invoice_number || 'DRAFT'}
                      </td>
                      <td className="py-3.5 px-4 text-[#374151] whitespace-nowrap">
                        {inv.business_profiles?.name || '—'}
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-[#0F172A] truncate max-w-[180px]">
                          {inv.customer_name}
                        </p>
                        {inv.customer_phone && (
                          <p className="text-[11px] text-[#64748B]">{inv.customer_phone}</p>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-[#475569] whitespace-nowrap">
                        {formatDateIN(inv.invoice_date)}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusPill status={inv.status} />
                      </td>
                      <td className="py-3.5 px-4">
                        <PaymentPill invoice={inv} />
                      </td>
                      <td className="py-3.5 px-4 text-right font-bold text-[#0F172A] tabular-nums whitespace-nowrap">
                        {formatINR(inv.total_amount)}
                      </td>
                      <td className="py-3.5 px-4 text-right tabular-nums whitespace-nowrap font-semibold text-[#DC2626]">
                        {inv.status === 'issued' ? formatINR(inv.outstanding_amount) : '—'}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => navigate(`/admin/invoices/${inv.id}`)}
                            className="p-2 rounded-[8px] text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition-colors"
                            title="View / Print Invoice"
                            aria-label={`View invoice ${inv.invoice_number || inv.customer_name}`}
                          >
                            <Eye size={16} />
                          </button>
                          {inv.status === 'draft' && (
                            <>
                              <button
                                type="button"
                                onClick={() => navigate(`/admin/invoices/${inv.id}/edit`)}
                                className="p-2 rounded-[8px] text-[#475569] hover:text-[#2563EB] hover:bg-[#EFF6FF] transition-colors"
                                title="Edit Draft"
                                aria-label="Edit draft invoice"
                              >
                                <Pencil size={15} />
                              </button>
                              <button
                                type="button"
                                disabled={deletingDraftId === inv.id}
                                onClick={() => handleDeleteDraft(inv)}
                                className="p-2 rounded-[8px] text-[#475569] hover:text-[#DC2626] hover:bg-[#FEF2F2] transition-colors disabled:opacity-40"
                                title="Delete Draft"
                                aria-label="Delete draft invoice"
                              >
                                {deletingDraftId === inv.id ? (
                                  <Loader2 size={15} className="animate-spin" />
                                ) : (
                                  <Trash2 size={15} />
                                )}
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards */}
          <div className="md:hidden space-y-2.5">
            {filteredInvoices.map((inv) => (
              <div
                key={inv.id}
                className="bg-white rounded-[14px] border border-[#E5E7EB] p-4 shadow-sm space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-[13px] font-bold text-[#0F172A]">
                      {inv.invoice_number || 'DRAFT'}
                    </p>
                    <p className="text-[14px] font-bold text-[#111827] truncate mt-0.5">
                      {inv.customer_name}
                    </p>
                    <p className="text-[11px] text-[#64748B]">
                      {inv.business_profiles?.name} • {formatDateIN(inv.invoice_date)}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <StatusPill status={inv.status} />
                    <PaymentPill invoice={inv} />
                  </div>
                </div>

                <div className="pt-2.5 border-t border-[#F1F5F9] flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] text-[#64748B]">
                      Total:{' '}
                      <span className="font-bold text-[#0F172A] tabular-nums">
                        {formatINR(inv.total_amount)}
                      </span>
                    </p>
                    {inv.status === 'issued' && Number(inv.outstanding_amount) > 0 && (
                      <p className="text-[11px] text-[#DC2626] font-semibold tabular-nums">
                        Due: {formatINR(inv.outstanding_amount)}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {inv.status === 'draft' && (
                      <button
                        type="button"
                        onClick={() => navigate(`/admin/invoices/${inv.id}/edit`)}
                        className="px-3 py-1.5 rounded-[8px] border border-[#E5E7EB] text-[12px] font-semibold text-[#0F172A]"
                      >
                        Edit
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => navigate(`/admin/invoices/${inv.id}`)}
                      className="px-3 py-1.5 rounded-[8px] bg-[#0F172A] text-white text-[12px] font-semibold"
                    >
                      View
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Business Profiles Config Modal */}
      {showBusinessModal && (
        <BusinessProfilesModal
          open={showBusinessModal}
          businesses={businesses}
          onClose={() => setShowBusinessModal(false)}
          onSaved={loadData}
        />
      )}
    </AdminLayout>
  );
};

export default InvoiceDashboard;
