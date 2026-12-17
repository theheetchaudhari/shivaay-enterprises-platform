export const PAYMENT_METHODS = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other'];

export const FONT_FAMILY_OPTIONS = [
  { value: 'manrope', label: 'Manrope (Modern Sans)', css: "'Manrope', sans-serif" },
  { value: 'space_grotesk', label: 'Space Grotesk (Geometric)', css: "'Space Grotesk', sans-serif" },
  { value: 'classic_serif', label: 'Classic Serif (Editorial)', css: "Georgia, 'Times New Roman', serif" },
  { value: 'system_sans', label: 'System Sans (Clean Neutral)', css: "system-ui, -apple-system, 'Segoe UI', sans-serif" },
];

export const POSITION_OPTIONS = [
  { value: 'left', label: 'Left' },
  { value: 'center', label: 'Center' },
  { value: 'right', label: 'Right' },
];

export const WATERMARK_POSITIONS = [
  { value: 'center', label: 'Center' },
  { value: 'diagonal', label: 'Center Diagonal (-30°)' },
  { value: 'top_right', label: 'Top Right' },
  { value: 'bottom_right', label: 'Bottom Right' },
  { value: 'top_left', label: 'Top Left' },
  { value: 'bottom_left', label: 'Bottom Left' },
];

export const TEMPLATE_PRESETS = [
  {
    key: 'classic_corporate',
    name: 'Classic Corporate',
    description: 'Deep navy header band, structured table grid, and executive footer.',
    defaults: {
      primary_color: '#0F172A',
      accent_color: '#DC2626',
      text_color: '#111827',
      muted_color: '#64748B',
      surface_color: '#F8FAFC',
      header_text: 'COMMERCIAL SALE INVOICE',
    },
  },
  {
    key: 'modern_minimal',
    name: 'Modern Minimal',
    description: 'Airy Swiss layout with crisp rules, blue accent bar, and clean spacing.',
    defaults: {
      primary_color: '#1E293B',
      accent_color: '#2563EB',
      text_color: '#0F172A',
      muted_color: '#64748B',
      surface_color: '#F8FAFC',
      header_text: 'BILL OF SALE',
    },
  },
  {
    key: 'bold_ledger',
    name: 'Bold Ledger',
    description: 'High-contrast wholesale ledger format built for bulk item invoices.',
    defaults: {
      primary_color: '#111827',
      accent_color: '#B91C1C',
      text_color: '#111827',
      muted_color: '#4B5563',
      surface_color: '#F1F5F9',
      header_text: 'WHOLESALE SUPPLY MEMO',
    },
  },
];

export const INVOICE_STATUS_META = {
  draft: {
    label: 'Draft',
    badgeClass: 'bg-[#F1F5F9] text-[#475569] border border-[#CBD5E1]',
    dotClass: 'bg-[#64748B]',
  },
  issued: {
    label: 'Issued',
    badgeClass: 'bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]',
    dotClass: 'bg-[#2563EB]',
  },
  cancelled: {
    label: 'Cancelled',
    badgeClass: 'bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]',
    dotClass: 'bg-[#DC2626]',
  },
};

export const PAYMENT_STATUS_META = {
  unpaid: {
    label: 'Unpaid',
    badgeClass: 'bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]',
    dotClass: 'bg-[#DC2626]',
  },
  partial: {
    label: 'Partially Paid',
    badgeClass: 'bg-[#FFFBEB] text-[#D97706] border border-[#FDE68A]',
    dotClass: 'bg-[#F59E0B]',
  },
  paid: {
    label: 'Paid',
    badgeClass: 'bg-[#DCFCE7] text-[#16A34A] border border-[#BBF7D0]',
    dotClass: 'bg-[#16A34A]',
  },
};

export function roundMoney(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function formatINR(value, fallback = '₹0.00') {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  const absFormatted = Math.abs(num).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return num < 0 ? `-\u20B9${absFormatted}` : `\u20B9${absFormatted}`;
}

export function formatDateIN(dateStr) {
  if (!dateStr) return '—';
  const normalized = String(dateStr).length === 10 ? `${dateStr}T00:00:00` : dateStr;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTimeIN(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getTodayISODate() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getIndianFinancialYear(dateStr) {
  const d = dateStr ? new Date(`${String(dateStr).slice(0, 10)}T00:00:00`) : new Date();
  const safeDate = Number.isNaN(d.getTime()) ? new Date() : d;
  const year = safeDate.getFullYear();
  const month = safeDate.getMonth() + 1;
  const startYear = month >= 4 ? year : year - 1;
  const startShort = String(startYear % 100).padStart(2, '0');
  const endShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startShort}-${endShort}`;
}

export function calculateLineTotals({
  unitPrice = 0,
  quantity = 1,
  discountType = 'none',
  discountValue = 0,
}) {
  const qty = Number.isInteger(Number(quantity)) ? Math.max(0, Number(quantity)) : 0;
  const price = Math.max(0, roundMoney(unitPrice));
  const lineGross = roundMoney(price * qty);

  let discountAmount = 0;
  const cleanVal = Math.max(0, roundMoney(discountValue));
  if (discountType === 'percent') {
    const pct = Math.min(100, cleanVal);
    discountAmount = roundMoney((lineGross * pct) / 100);
  } else if (discountType === 'fixed') {
    discountAmount = Math.min(lineGross, cleanVal);
  }

  const lineTotal = Math.max(0, roundMoney(lineGross - discountAmount));
  return {
    quantity: qty,
    unitPrice: price,
    lineGross,
    discountAmount,
    lineTotal,
  };
}

export function calculateInvoiceTotals({
  items = [],
  overallDiscountType = 'none',
  overallDiscountValue = 0,
}) {
  let grossAmount = 0;
  let itemDiscountTotal = 0;
  let subtotal = 0;

  for (const item of items) {
    const calc = calculateLineTotals({
      unitPrice: item.unit_price,
      quantity: item.quantity,
      discountType: item.discount_type || 'none',
      discountValue: item.discount_value || 0,
    });
    grossAmount = roundMoney(grossAmount + calc.lineGross);
    itemDiscountTotal = roundMoney(itemDiscountTotal + calc.discountAmount);
    subtotal = roundMoney(subtotal + calc.lineTotal);
  }

  let overallDiscountAmount = 0;
  const cleanOverallVal = Math.max(0, roundMoney(overallDiscountValue));
  if (overallDiscountType === 'percent') {
    const pct = Math.min(100, cleanOverallVal);
    overallDiscountAmount = roundMoney((subtotal * pct) / 100);
  } else if (overallDiscountType === 'fixed') {
    overallDiscountAmount = Math.min(subtotal, cleanOverallVal);
  }

  // V1 enforces 0 GST on Shivaay Enterprise and on Siddhi Insulation until accountant confirmation
  const taxAmount = 0;
  const totalAmount = Math.max(0, roundMoney(subtotal - overallDiscountAmount + taxAmount));

  return {
    grossAmount,
    itemDiscountTotal,
    subtotal,
    overallDiscountAmount,
    taxAmount,
    totalAmount,
  };
}

export function computeInvoiceDashboardMetrics(invoices = []) {
  let issuedCount = 0;
  let draftCount = 0;
  let cancelledCount = 0;
  let totalSales = 0;
  let amountReceived = 0;
  let outstandingAmount = 0;
  let unpaidCount = 0;
  let partialCount = 0;
  let paidCount = 0;

  for (const inv of invoices) {
    if (inv.status === 'draft') {
      draftCount += 1;
      continue;
    }
    if (inv.status === 'cancelled') {
      cancelledCount += 1;
      continue;
    }
    if (inv.status === 'issued') {
      issuedCount += 1;
      totalSales = roundMoney(totalSales + Number(inv.total_amount || 0));
      amountReceived = roundMoney(amountReceived + Number(inv.amount_received || 0));
      outstandingAmount = roundMoney(outstandingAmount + Number(inv.outstanding_amount || 0));
      if (inv.payment_status === 'paid') paidCount += 1;
      else if (inv.payment_status === 'partial') partialCount += 1;
      else unpaidCount += 1;
    }
  }

  return {
    totalInvoices: invoices.length,
    issuedCount,
    draftCount,
    cancelledCount,
    totalSales,
    amountReceived,
    outstandingAmount,
    unpaidCount,
    partialCount,
    paidCount,
  };
}

export function computeMonthlySalesSummary(invoices = []) {
  const buckets = new Map();

  for (const inv of invoices) {
    if (inv.status !== 'issued' || !inv.invoice_date) continue;
    const monthKey = String(inv.invoice_date).slice(0, 7); // YYYY-MM
    if (!/^\d{4}-\d{2}$/.test(monthKey)) continue;

    if (!buckets.has(monthKey)) {
      const [y, m] = monthKey.split('-').map(Number);
      const labelDate = new Date(y, m - 1, 1);
      buckets.set(monthKey, {
        monthKey,
        monthLabel: labelDate.toLocaleDateString('en-IN', {
          month: 'short',
          year: 'numeric',
        }),
        invoiceCount: 0,
        totalSales: 0,
        amountReceived: 0,
        outstandingAmount: 0,
      });
    }

    const row = buckets.get(monthKey);
    row.invoiceCount += 1;
    row.totalSales = roundMoney(row.totalSales + Number(inv.total_amount || 0));
    row.amountReceived = roundMoney(row.amountReceived + Number(inv.amount_received || 0));
    row.outstandingAmount = roundMoney(row.outstandingAmount + Number(inv.outstanding_amount || 0));
  }

  return Array.from(buckets.values()).sort((a, b) => b.monthKey.localeCompare(a.monthKey));
}

export function formatBusinessAddress(biz) {
  if (!biz) return '';
  const line1 = [biz.address_line1, biz.address_line2].filter(Boolean).join(', ');
  const line2 = [biz.city, biz.state, biz.pincode].filter(Boolean).join(', ');
  return [line1, line2].filter(Boolean).join(' • ');
}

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
