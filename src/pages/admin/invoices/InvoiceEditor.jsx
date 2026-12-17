import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  Plus,
  Trash2,
  Save,
  Send,
  Eye,
  Loader2,
  AlertCircle,
  CheckCircle2,
  ShieldAlert,
  UserCheck,
  Search,
  X,
  AlertTriangle,
  Boxes,
} from 'lucide-react';
import AdminLayout from '../../../layouts/AdminLayout';
import CustomSelect from '../inventory/CustomSelect';
import CustomDatePicker from '../inventory/CustomDatePicker';
import InvoiceA4Preview from './InvoiceA4Preview';
import {
  calculateLineTotals,
  calculateInvoiceTotals,
  createClientRequestId,
  formatINR,
  getTodayISODate,
} from './invoiceCalculations';
import {
  fetchBusinessProfiles,
  fetchInvoiceThemes,
  fetchSelectableProducts,
  fetchSavedCustomersForAutofill,
  fetchInvoiceDetail,
  saveInvoiceDraft,
  issueInvoice,
} from './invoiceService';

function createEmptyLine() {
  return {
    tempId: createClientRequestId(),
    product_id: '',
    product_name_snapshot: '',
    sku_snapshot: '',
    stock_unit_snapshot: 'pcs',
    master_unit_price: null,
    unit_price: '',
    quantity: '1',
    discount_type: 'none',
    discount_value: '0',
  };
}

const InvoiceEditor = () => {
  const { id } = useParams();
  const isEditing = Boolean(id);
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [businesses, setBusinesses] = useState([]);
  const [themes, setThemes] = useState([]);
  const [products, setProducts] = useState([]);
  const [savedCustomers, setSavedCustomers] = useState([]);

  // Draft form state
  const [invoiceId, setInvoiceId] = useState(id || null);
  const [businessProfileId, setBusinessProfileId] = useState('');
  const [themeId, setThemeId] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(getTodayISODate());
  const [dueDate, setDueDate] = useState('');

  const [isWalkIn, setIsWalkIn] = useState(false);
  const [saveCustomer, setSaveCustomer] = useState(false);
  const [invoiceCustomerId, setInvoiceCustomerId] = useState(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [customerGstin, setCustomerGstin] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [showCustomerSuggestions, setShowCustomerSuggestions] = useState(false);

  const [lines, setLines] = useState([createEmptyLine()]);
  const [overallDiscountType, setOverallDiscountType] = useState('none');
  const [overallDiscountValue, setOverallDiscountValue] = useState('0');
  const [notes, setNotes] = useState('');
  const [termsAndConditions, setTermsAndConditions] = useState('');

  // Action & modal states
  const [saving, setSaving] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [formError, setFormError] = useState(null);
  const [successBanner, setSuccessBanner] = useState(null);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [showIssueConfirmModal, setShowIssueConfirmModal] = useState(false);

  const isSubmittingRef = useRef(false);
  const issueRequestIdRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [bizList, themeList, prodList, custList, existingDetail] = await Promise.all([
          fetchBusinessProfiles(),
          fetchInvoiceThemes(),
          fetchSelectableProducts(),
          fetchSavedCustomersForAutofill(),
          id ? fetchInvoiceDetail(id) : Promise.resolve(null),
        ]);

        if (cancelled) return;

        if (id && !existingDetail) {
          setLoadError('Draft invoice not found.');
          setLoading(false);
          return;
        }

        if (existingDetail && existingDetail.invoice.status !== 'draft') {
          navigate(`/admin/invoices/${id}`, { replace: true });
          return;
        }

        setBusinesses(bizList);
        setThemes(themeList);
        setProducts(prodList);
        setSavedCustomers(custList);

        if (existingDetail) {
          const inv = existingDetail.invoice;
          setInvoiceId(inv.id);
          setBusinessProfileId(inv.business_profile_id);
          setThemeId(inv.theme_id || '');
          setInvoiceDate(inv.invoice_date || getTodayISODate());
          setDueDate(inv.due_date || '');
          setIsWalkIn(Boolean(inv.is_walk_in));
          setInvoiceCustomerId(inv.invoice_customer_id || null);
          setCustomerName(inv.customer_name || '');
          setCustomerPhone(inv.customer_phone || '');
          setCustomerEmail(inv.customer_email || '');
          setCustomerAddress(inv.customer_address || '');
          setCustomerGstin(inv.customer_gstin || '');
          setOverallDiscountType(inv.overall_discount_type || 'none');
          setOverallDiscountValue(String(inv.overall_discount_value ?? 0));
          setNotes(inv.notes || '');
          setTermsAndConditions(inv.terms_and_conditions || '');
          setLines(
            existingDetail.items.length > 0
              ? existingDetail.items.map((it) => ({
                  tempId: it.id,
                  product_id: it.product_id,
                  product_name_snapshot: it.product_name_snapshot,
                  sku_snapshot: it.sku_snapshot || '',
                  stock_unit_snapshot: it.stock_unit_snapshot || 'pcs',
                  master_unit_price: it.master_unit_price,
                  unit_price: String(it.unit_price),
                  quantity: String(it.quantity),
                  discount_type: it.discount_type || 'none',
                  discount_value: String(it.discount_value ?? 0),
                }))
              : [createEmptyLine()]
          );
        } else {
          const defaultBiz =
            bizList.find((b) => b.code === 'shivaay_enterprise') || bizList[0] || null;
          if (defaultBiz) {
            setBusinessProfileId(defaultBiz.id);
            const defTheme =
              themeList.find(
                (t) => t.business_profile_id === defaultBiz.id && t.is_default
              ) || themeList.find((t) => t.business_profile_id === defaultBiz.id);
            setThemeId(defTheme?.id || '');
            setTermsAndConditions(defaultBiz.default_terms || '');
          }
        }

        setLoading(false);
      } catch (err) {
        if (!cancelled) {
          setLoadError(err.message || 'Failed to load invoice builder.');
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [id, navigate]);

  const selectedBusiness = useMemo(
    () => businesses.find((b) => b.id === businessProfileId) || null,
    [businesses, businessProfileId]
  );

  const availableThemes = useMemo(
    () => themes.filter((t) => t.business_profile_id === businessProfileId),
    [themes, businessProfileId]
  );

  const selectedTheme = useMemo(
    () =>
      availableThemes.find((t) => t.id === themeId) ||
      availableThemes.find((t) => t.is_default) ||
      availableThemes[0] ||
      null,
    [availableThemes, themeId]
  );

  const productMap = useMemo(() => {
    const map = new Map();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const productOptions = useMemo(
    () =>
      products.map((p) => ({
        value: p.id,
        label: p.name,
        sublabel: `${p.sku} • Stock: ${p.available_quantity} ${p.stock_unit} • ${
          p.price !== null ? formatINR(p.price) : 'Price not set'
        }`,
      })),
    [products]
  );

  const filteredCustomerSuggestions = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return savedCustomers.slice(0, 8);
    return savedCustomers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (c.phone && c.phone.toLowerCase().includes(q))
      )
      .slice(0, 8);
  }, [savedCustomers, customerSearch]);

  const handleSelectBusiness = (nextBizId) => {
    setBusinessProfileId(nextBizId);
    const biz = businesses.find((b) => b.id === nextBizId);
    const nextThemes = themes.filter((t) => t.business_profile_id === nextBizId);
    const defTheme = nextThemes.find((t) => t.is_default) || nextThemes[0];
    setThemeId(defTheme?.id || '');
    if (biz && !termsAndConditions.trim()) {
      setTermsAndConditions(biz.default_terms || '');
    }
    issueRequestIdRef.current = null;
  };

  const handleApplySavedCustomer = (cust) => {
    setIsWalkIn(false);
    setInvoiceCustomerId(cust.invoice_customer_id);
    setCustomerName(cust.name);
    setCustomerPhone(cust.phone || '');
    setCustomerEmail(cust.email || '');
    setCustomerAddress(cust.address || '');
    setCustomerGstin(cust.gstin || '');
    setCustomerSearch('');
    setShowCustomerSuggestions(false);
  };

  const handleSelectProduct = (tempId, prodId) => {
    const prod = productMap.get(prodId);
    issueRequestIdRef.current = null;
    setLines((prev) =>
      prev.map((line) => {
        if (line.tempId !== tempId) return line;
        if (!prod) return { ...line, product_id: '' };
        return {
          ...line,
          product_id: prod.id,
          product_name_snapshot: prod.name,
          sku_snapshot: prod.sku || '',
          stock_unit_snapshot: prod.stock_unit || 'pcs',
          master_unit_price: prod.price,
          unit_price: prod.price !== null && prod.price !== undefined ? String(prod.price) : '0',
        };
      })
    );
  };

  const handleLineChange = (tempId, field, value) => {
    issueRequestIdRef.current = null;
    setLines((prev) =>
      prev.map((line) => (line.tempId === tempId ? { ...line, [field]: value } : line))
    );
  };

  const handleAddLine = () => {
    issueRequestIdRef.current = null;
    setLines((prev) => [...prev, createEmptyLine()]);
  };

  const handleRemoveLine = (tempId) => {
    issueRequestIdRef.current = null;
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.tempId !== tempId) : prev));
  };

  const computedLines = useMemo(
    () =>
      lines.map((line) => {
        const parsedQty = /^\d+$/.test(String(line.quantity).trim())
          ? Number.parseInt(String(line.quantity).trim(), 10)
          : 0;
        const calc = calculateLineTotals({
          unitPrice: line.unit_price,
          quantity: parsedQty,
          discountType: line.discount_type,
          discountValue: line.discount_value,
        });
        const prod = productMap.get(line.product_id);
        return {
          ...line,
          parsedQty,
          ...calc,
          available_quantity: prod?.available_quantity ?? null,
        };
      }),
    [lines, productMap]
  );

  const totals = useMemo(
    () =>
      calculateInvoiceTotals({
        items: computedLines,
        overallDiscountType,
        overallDiscountValue,
      }),
    [computedLines, overallDiscountType, overallDiscountValue]
  );

  // Aggregate requested quantities per product to warn when combined lines exceed available stock
  const stockShortfalls = useMemo(() => {
    const requestedByProduct = new Map();
    for (const line of computedLines) {
      if (!line.product_id || line.parsedQty <= 0) continue;
      requestedByProduct.set(
        line.product_id,
        (requestedByProduct.get(line.product_id) || 0) + line.parsedQty
      );
    }

    const warnings = [];
    for (const [prodId, reqQty] of requestedByProduct.entries()) {
      const prod = productMap.get(prodId);
      if (prod && reqQty > prod.available_quantity) {
        warnings.push({
          productId: prodId,
          name: prod.name,
          requested: reqQty,
          available: prod.available_quantity,
          unit: prod.stock_unit,
        });
      }
    }
    return warnings;
  }, [computedLines, productMap]);

  const validateForm = () => {
    if (!businessProfileId) return 'Please select a legal business profile.';
    if (!invoiceDate) return 'Please select an invoice date.';
    if (!isWalkIn && !customerName.trim()) {
      return 'Enter customer name or mark this sale as a Walk-in Customer.';
    }
    if (lines.length === 0) return 'Add at least one product line.';

    for (let i = 0; i < computedLines.length; i += 1) {
      const l = computedLines[i];
      if (!l.product_id) return `Select a product for line #${i + 1}.`;
      if (!Number.isInteger(l.parsedQty) || l.parsedQty <= 0) {
        return `Quantity for "${l.product_name_snapshot || `Line #${i + 1}`}" must be a whole number greater than 0.`;
      }
      const priceNum = Number(l.unit_price);
      if (!Number.isFinite(priceNum) || priceNum < 0) {
        return `Enter a valid unit price for "${l.product_name_snapshot}".`;
      }
      const lineDiscNum = Number(l.discount_value || 0);
      if (l.discount_type !== 'none' && (!Number.isFinite(lineDiscNum) || lineDiscNum < 0)) {
        return `Discount value cannot be negative on line #${i + 1}.`;
      }
      if (l.discount_type === 'percent' && lineDiscNum > 100) {
        return `Discount percentage cannot exceed 100% on line #${i + 1}.`;
      }
    }

    const overallDiscNum = Number(overallDiscountValue || 0);
    if (overallDiscountType !== 'none' && (!Number.isFinite(overallDiscNum) || overallDiscNum < 0)) {
      return 'Overall discount value cannot be negative.';
    }
    if (overallDiscountType === 'percent' && overallDiscNum > 100) {
      return 'Overall discount percentage cannot exceed 100%.';
    }

    return null;
  };

  const buildPayload = () => ({
    id: invoiceId || null,
    business_profile_id: businessProfileId,
    theme_id: selectedTheme?.id || null,
    invoice_date: invoiceDate,
    due_date: dueDate || null,
    is_walk_in: isWalkIn,
    save_customer: !isWalkIn && saveCustomer,
    invoice_customer_id: isWalkIn ? null : invoiceCustomerId,
    customer_name: isWalkIn ? customerName.trim() || 'Walk-in Customer' : customerName.trim(),
    customer_phone: customerPhone.trim() || null,
    customer_email: customerEmail.trim() || null,
    customer_address: customerAddress.trim() || null,
    customer_gstin: customerGstin.trim() || null,
    overall_discount_type: overallDiscountType,
    overall_discount_value: Number(overallDiscountValue || 0),
    notes: notes.trim() || null,
    terms_and_conditions: termsAndConditions.trim() || null,
    items: computedLines.map((l) => ({
      product_id: l.product_id,
      quantity: l.parsedQty,
      unit_price: Number(l.unit_price),
      discount_type: l.discount_type,
      discount_value: Number(l.discount_value || 0),
    })),
  });

  const handleSaveDraft = async () => {
    if (isSubmittingRef.current) return;
    const validationErr = validateForm();
    if (validationErr) {
      setFormError(validationErr);
      return;
    }

    isSubmittingRef.current = true;
    setSaving(true);
    setFormError(null);
    setSuccessBanner(null);

    try {
      const saved = await saveInvoiceDraft(buildPayload());
      setInvoiceId(saved.id);
      setSuccessBanner('Draft saved (no stock was deducted).');
      if (!isEditing) {
        navigate(`/admin/invoices/${saved.id}/edit`, { replace: true });
      }
    } catch (err) {
      setFormError(err.message || 'Failed to save draft invoice.');
    } finally {
      isSubmittingRef.current = false;
      setSaving(false);
    }
  };

  const handleOpenIssueConfirm = () => {
    const validationErr = validateForm();
    if (validationErr) {
      setFormError(validationErr);
      return;
    }
    if (stockShortfalls.length > 0) {
      setFormError(
        `Insufficient stock for ${stockShortfalls
          .map((w) => `${w.name} (need ${w.requested}, available ${w.available})`)
          .join(', ')}.`
      );
      return;
    }
    setFormError(null);
    setShowIssueConfirmModal(true);
  };

  const handleConfirmIssue = async () => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setIssuing(true);
    setFormError(null);

    if (!issueRequestIdRef.current) {
      issueRequestIdRef.current = createClientRequestId();
    }

    try {
      const savedDraft = await saveInvoiceDraft(buildPayload());
      setInvoiceId(savedDraft.id);
      const issued = await issueInvoice(savedDraft.id, issueRequestIdRef.current);
      issueRequestIdRef.current = null;
      navigate(`/admin/invoices/${issued.id}`, { replace: true });
    } catch (err) {
      setFormError(err.message || 'Failed to issue invoice. No stock was deducted.');
      setShowIssueConfirmModal(false);
    } finally {
      isSubmittingRef.current = false;
      setIssuing(false);
    }
  };

  const previewInvoiceObj = useMemo(
    () => ({
      invoice_number: 'DRAFT PREVIEW',
      invoice_date: invoiceDate,
      due_date: dueDate || null,
      status: 'draft',
      payment_status: 'unpaid',
      is_walk_in: isWalkIn,
      customer_name: isWalkIn ? customerName.trim() || 'Walk-in Customer' : customerName.trim() || 'Customer Name',
      customer_phone: customerPhone.trim() || null,
      customer_email: customerEmail.trim() || null,
      customer_address: customerAddress.trim() || null,
      customer_gstin: customerGstin.trim() || null,
      gross_amount: totals.grossAmount,
      item_discount_total: totals.itemDiscountTotal,
      subtotal: totals.subtotal,
      overall_discount_type: overallDiscountType,
      overall_discount_value: Number(overallDiscountValue || 0),
      overall_discount_amount: totals.overallDiscountAmount,
      tax_amount: 0,
      total_amount: totals.totalAmount,
      amount_received: 0,
      outstanding_amount: totals.totalAmount,
      notes,
      terms_and_conditions: termsAndConditions,
    }),
    [
      invoiceDate,
      dueDate,
      isWalkIn,
      customerName,
      customerPhone,
      customerEmail,
      customerAddress,
      customerGstin,
      totals,
      overallDiscountType,
      overallDiscountValue,
      notes,
      termsAndConditions,
    ]
  );

  const previewItems = useMemo(
    () =>
      computedLines.map((l) => ({
        id: l.tempId,
        product_id: l.product_id,
        product_name_snapshot: l.product_name_snapshot || 'Selected Product',
        sku_snapshot: l.sku_snapshot,
        stock_unit_snapshot: l.stock_unit_snapshot,
        master_unit_price: l.master_unit_price,
        unit_price: Number(l.unit_price || 0),
        quantity: l.parsedQty || 0,
        discount_type: l.discount_type,
        discount_value: Number(l.discount_value || 0),
        discount_amount: l.discountAmount,
        line_gross: l.lineGross,
        line_total: l.lineTotal,
      })),
    [computedLines]
  );

  return (
    <AdminLayout pageTitle={isEditing ? 'Edit Draft Invoice' : 'Create Invoice'}>
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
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
            <p className="text-[11px] font-semibold uppercase tracking-widest text-[#6B7280]">
              {isEditing ? 'Draft Mode • No Stock Deducted' : 'New Commercial Invoice'}
            </p>
            <h2 className="text-[20px] sm:text-[24px] font-heading font-bold text-[#0F172A]">
              {isEditing ? 'Edit Draft Invoice' : 'Create Invoice'}
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            id="editor-preview-btn"
            type="button"
            disabled={loading}
            onClick={() => setShowPreviewModal(true)}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[12px] bg-white border border-[#E5E7EB] text-[13px] font-semibold text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50"
          >
            <Eye size={15} />
            A4 Preview
          </button>
          <button
            id="editor-save-draft-btn"
            type="button"
            disabled={loading || saving || issuing}
            onClick={handleSaveDraft}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-[12px] bg-[#0F172A] text-white text-[13px] font-semibold hover:bg-[#1e293b] disabled:opacity-50"
          >
            {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
            Save Draft
          </button>
          <button
            id="editor-issue-btn"
            type="button"
            disabled={loading || saving || issuing}
            onClick={handleOpenIssueConfirm}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-[12px] bg-[#DC2626] text-white text-[13px] font-semibold hover:bg-[#b91c1c] shadow-sm disabled:opacity-50"
          >
            <Send size={15} />
            Issue Invoice
          </button>
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-[16px] border border-[#E5E7EB] py-20 flex flex-col items-center justify-center gap-3">
          <Loader2 size={28} className="animate-spin text-[#0F172A]" />
          <p className="text-[13px] text-[#64748B]">Loading products, business profiles &amp; themes…</p>
        </div>
      ) : loadError ? (
        <div className="bg-white rounded-[16px] border border-[#FECACA] p-8 text-center">
          <AlertTriangle size={28} className="text-[#DC2626] mx-auto mb-2" />
          <p className="text-[15px] font-bold text-[#0F172A]">{loadError}</p>
          <button
            type="button"
            onClick={() => navigate('/admin/invoices')}
            className="mt-4 px-4 py-2 rounded-[10px] bg-[#0F172A] text-white text-[13px] font-semibold"
          >
            Back to Invoices
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-[14px] px-4 py-3 text-[13px] font-medium"
            >
              <AlertCircle size={17} className="shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {successBanner && (
            <div className="flex items-center justify-between gap-3 bg-[#F0FDF4] border border-[#86EFAC] text-[#166534] rounded-[14px] px-4 py-3 text-[13px] font-semibold">
              <div className="flex items-center gap-2">
                <CheckCircle2 size={17} className="shrink-0" />
                <span>{successBanner}</span>
              </div>
              <button
                type="button"
                onClick={() => setSuccessBanner(null)}
                className="p-1 rounded hover:bg-[#DCFCE7]"
                aria-label="Dismiss message"
              >
                <X size={15} />
              </button>
            </div>
          )}

          {/* 1. Seller Business Profile & Dates & Design */}
          <div className="bg-white rounded-[16px] border border-[#E5E7EB] p-4 sm:p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <h3 className="text-[14px] font-bold text-[#0F172A]">
                1. Legal Seller &amp; Document Settings
              </h3>
              <span className="text-[11px] font-medium text-[#64748B]">
                Invoice number is generated automatically on issuance
              </span>
            </div>

            {/* Business Profile Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {businesses.map((biz) => {
                const selected = biz.id === businessProfileId;
                return (
                  <button
                    key={biz.id}
                    id={`select-business-${biz.code}`}
                    type="button"
                    onClick={() => handleSelectBusiness(biz.id)}
                    className={`p-3.5 rounded-[14px] border text-left transition-all ${
                      selected
                        ? 'border-[#0F172A] bg-[#0F172A] text-white shadow-sm'
                        : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#0F172A] hover:bg-[#F1F5F9]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[14px] font-bold">{biz.name}</span>
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
                          selected ? 'bg-white/20 text-white' : 'bg-white text-[#475569] border border-[#E5E7EB]'
                        }`}
                      >
                        Prefix: {biz.invoice_prefix}
                      </span>
                    </div>
                    <p className={`text-[11px] mt-1 ${selected ? 'text-white/80' : 'text-[#64748B]'}`}>
                      {biz.code === 'shivaay_enterprise'
                        ? 'Unregistered • Normal commercial receipts (No GST)'
                        : 'GST profile • Tax issuance disabled until accountant confirmation'}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="flex items-start gap-2.5 bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] rounded-[12px] px-3.5 py-2.5 text-[12px]">
              <ShieldAlert size={16} className="shrink-0 mt-0.5 text-[#D97706]" />
              <p>
                <span className="font-bold">Legal Seller Policy:</span> Select the actual legal
                supplying business. Never switch the seller merely to satisfy a customer&apos;s
                preference. GST is disabled on all V1 invoices.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                  Invoice Date *
                </label>
                <CustomDatePicker
                  id="editor-invoice-date"
                  value={invoiceDate}
                  onChange={setInvoiceDate}
                  placeholder="Select invoice date"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                  Due Date (Optional)
                </label>
                <CustomDatePicker
                  id="editor-due-date"
                  value={dueDate}
                  onChange={setDueDate}
                  minDate={invoiceDate || undefined}
                  placeholder="Optional due date"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[12px] font-semibold text-[#374151]">
                    Invoice Design Template
                  </label>
                  <button
                    type="button"
                    onClick={() => navigate('/admin/invoices/studio')}
                    className="text-[11px] font-semibold text-[#2563EB] hover:underline"
                  >
                    Customize
                  </button>
                </div>
                <CustomSelect
                  id="editor-theme-select"
                  value={selectedTheme?.id || ''}
                  onChange={setThemeId}
                  options={availableThemes.map((t) => ({
                    value: t.id,
                    label: t.is_default ? `${t.name} (Default)` : t.name,
                  }))}
                  placeholder="Select design…"
                />
              </div>
            </div>
          </div>

          {/* 2. Customer Details */}
          <div className="bg-white rounded-[16px] border border-[#E5E7EB] p-4 sm:p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <h3 className="text-[14px] font-bold text-[#0F172A]">2. Customer Details</h3>

              <label className="inline-flex items-center gap-2 text-[13px] font-semibold text-[#0F172A] cursor-pointer">
                <input
                  id="editor-walkin-toggle"
                  type="checkbox"
                  checked={isWalkIn}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIsWalkIn(checked);
                    if (checked) {
                      setSaveCustomer(false);
                      setInvoiceCustomerId(null);
                      if (!customerName.trim()) setCustomerName('Walk-in Customer');
                    } else if (customerName === 'Walk-in Customer') {
                      setCustomerName('');
                    }
                  }}
                  className="w-4 h-4 rounded border-[#CBD5E1] accent-[#0F172A]"
                />
                Walk-in Customer (No saved record required)
              </label>
            </div>

            {/* Autofill Lookup */}
            {!isWalkIn && (
              <div className="relative">
                <div className="relative">
                  <Search
                    size={15}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9CA3AF] pointer-events-none"
                  />
                  <input
                    id="editor-customer-autofill"
                    type="text"
                    value={customerSearch}
                    onFocus={() => setShowCustomerSuggestions(true)}
                    onChange={(e) => {
                      setCustomerSearch(e.target.value);
                      setShowCustomerSuggestions(true);
                    }}
                    placeholder="Autofill from saved or registered customers (search name or phone)…"
                    className="w-full h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[11px] pl-10 pr-8 text-[13px] text-[#111827] placeholder-[#9CA3AF] focus:outline-none focus:border-[#0F172A]"
                  />
                  {showCustomerSuggestions && (
                    <button
                      type="button"
                      onClick={() => setShowCustomerSuggestions(false)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#0F172A]"
                      aria-label="Close suggestions"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                {showCustomerSuggestions && filteredCustomerSuggestions.length > 0 && (
                  <div className="mt-1.5 bg-white border border-[#E5E7EB] rounded-[12px] shadow-lg max-h-56 overflow-y-auto divide-y divide-[#F1F5F9]">
                    {filteredCustomerSuggestions.map((cust) => (
                      <button
                        key={cust.key}
                        type="button"
                        onClick={() => handleApplySavedCustomer(cust)}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-[#F8FAFC] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-[#0F172A] truncate">
                            {cust.name}
                          </p>
                          <p className="text-[11px] text-[#64748B] truncate">
                            {[cust.phone, cust.address].filter(Boolean).join(' • ') || 'No phone/address'}
                          </p>
                        </div>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#F1F5F9] text-[#475569] shrink-0">
                          {cust.source === 'registered' ? 'Registered' : 'Saved'}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                  Customer Name {!isWalkIn && '*'}
                </label>
                <input
                  id="editor-customer-name"
                  type="text"
                  value={customerName}
                  onChange={(e) => {
                    setCustomerName(e.target.value);
                    setInvoiceCustomerId(null);
                  }}
                  placeholder={isWalkIn ? 'Walk-in Customer' : 'Shop / Buyer Name'}
                  className="w-full h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 text-[13px] focus:outline-none focus:border-[#0F172A]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                  Phone Number
                </label>
                <input
                  id="editor-customer-phone"
                  type="text"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="+91 98XXX XXXXX"
                  className="w-full h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 text-[13px] focus:outline-none focus:border-[#0F172A]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                  Email (Optional)
                </label>
                <input
                  id="editor-customer-email"
                  type="email"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="buyer@example.com"
                  className="w-full h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 text-[13px] focus:outline-none focus:border-[#0F172A]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                  Billing Address (Optional)
                </label>
                <input
                  id="editor-customer-address"
                  type="text"
                  value={customerAddress}
                  onChange={(e) => setCustomerAddress(e.target.value)}
                  placeholder="Street, Area, City, Pincode"
                  className="w-full h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 text-[13px] focus:outline-none focus:border-[#0F172A]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                  Customer GSTIN (Optional)
                </label>
                <input
                  id="editor-customer-gstin"
                  type="text"
                  value={customerGstin}
                  onChange={(e) => setCustomerGstin(e.target.value.toUpperCase())}
                  placeholder="24XXXXX0000X1Z5"
                  className="w-full h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 font-mono text-[13px] focus:outline-none focus:border-[#0F172A]"
                />
              </div>
            </div>

            {!isWalkIn && (
              <label className="inline-flex items-center gap-2 text-[12px] font-medium text-[#374151] cursor-pointer">
                <input
                  id="editor-save-customer-checkbox"
                  type="checkbox"
                  checked={saveCustomer}
                  onChange={(e) => setSaveCustomer(e.target.checked)}
                  className="w-4 h-4 rounded border-[#CBD5E1] accent-[#0F172A]"
                />
                <UserCheck size={14} className="text-[#16A34A]" />
                Save customer name &amp; phone for future autofill
              </label>
            )}
          </div>

          {/* 3. Line Items */}
          <div className="bg-white rounded-[16px] border border-[#E5E7EB] p-4 sm:p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-[14px] font-bold text-[#0F172A]">
                  3. Products &amp; Pricing
                </h3>
                <p className="text-[11px] text-[#64748B]">
                  Integer quantities only. Overrides apply to this invoice without changing master prices.
                </p>
              </div>
              <button
                id="editor-add-line-btn"
                type="button"
                onClick={handleAddLine}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-[#0F172A] text-white text-[12px] font-semibold hover:bg-[#1e293b]"
              >
                <Plus size={14} />
                Add Product Line
              </button>
            </div>

            {stockShortfalls.length > 0 && (
              <div className="flex items-start gap-2.5 bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] rounded-[12px] px-3.5 py-2.5 text-[12px]">
                <AlertTriangle size={16} className="shrink-0 mt-0.5 text-[#D97706]" />
                <div>
                  <p className="font-bold">Insufficient stock to issue:</p>
                  <p className="mt-0.5">
                    {stockShortfalls
                      .map(
                        (w) =>
                          `${w.name}: requested ${w.requested} ${w.unit}, available ${w.available} ${w.unit}`
                      )
                      .join(' • ')}
                    . You can still save as a draft, or adjust quantities before issuing.
                  </p>
                </div>
              </div>
            )}

            <div className="space-y-3">
              {computedLines.map((line, idx) => {
                const isOverridden =
                  line.master_unit_price !== null &&
                  line.master_unit_price !== undefined &&
                  Number(line.unit_price) !== Number(line.master_unit_price);

                const lowOrOut =
                  line.available_quantity !== null && line.parsedQty > line.available_quantity;

                return (
                  <div
                    key={line.tempId}
                    className="rounded-[14px] border border-[#E5E7EB] bg-[#F8FAFC] p-3.5 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                        Line #{idx + 1}
                        {line.sku_snapshot && (
                          <span className="ml-2 font-mono text-[#0F172A] bg-white border border-[#E5E7EB] px-1.5 py-0.5 rounded">
                            {line.sku_snapshot}
                          </span>
                        )}
                      </span>
                      <div className="flex items-center gap-3">
                        {line.available_quantity !== null && (
                          <span
                            className={`text-[11px] font-semibold ${
                              lowOrOut ? 'text-[#DC2626]' : 'text-[#16A34A]'
                            }`}
                          >
                            Stock: {line.available_quantity} {line.stock_unit_snapshot}
                          </span>
                        )}
                        {lines.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveLine(line.tempId)}
                            className="p-1.5 rounded-[8px] text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEF2F2]"
                            aria-label={`Remove line ${idx + 1}`}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-start">
                      {/* Product Select */}
                      <div className="md:col-span-4">
                        <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                          Product *
                        </label>
                        <CustomSelect
                          id={`line-product-${idx}`}
                          value={line.product_id}
                          onChange={(val) => handleSelectProduct(line.tempId, val)}
                          options={productOptions}
                          searchable
                          searchPlaceholder="Search product or SKU…"
                          placeholder="Choose product…"
                        />
                      </div>

                      {/* Quantity (integer) */}
                      <div className="md:col-span-2">
                        <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                          Qty ({line.stock_unit_snapshot}) *
                        </label>
                        <input
                          id={`line-qty-${idx}`}
                          type="number"
                          min="1"
                          step="1"
                          value={line.quantity}
                          onChange={(e) => handleLineChange(line.tempId, 'quantity', e.target.value)}
                          className="w-full h-11 bg-white border border-[#E5E7EB] rounded-[12px] px-3 text-[13px] font-semibold tabular-nums focus:outline-none focus:border-[#0F172A]"
                        />
                      </div>

                      {/* Unit Price Override */}
                      <div className="md:col-span-2">
                        <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                          Rate (₹) *
                        </label>
                        <input
                          id={`line-price-${idx}`}
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.unit_price}
                          onChange={(e) => handleLineChange(line.tempId, 'unit_price', e.target.value)}
                          className="w-full h-11 bg-white border border-[#E5E7EB] rounded-[12px] px-3 text-[13px] font-semibold tabular-nums focus:outline-none focus:border-[#0F172A]"
                        />
                        {isOverridden && (
                          <p className="text-[10px] text-[#D97706] font-semibold mt-0.5">
                            Master: {formatINR(line.master_unit_price)}
                          </p>
                        )}
                      </div>

                      {/* Line Discount */}
                      <div className="md:col-span-2">
                        <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                          Item Discount
                        </label>
                        <div className="flex gap-1">
                          <select
                            aria-label="Item discount type"
                            value={line.discount_type}
                            onChange={(e) =>
                              handleLineChange(line.tempId, 'discount_type', e.target.value)
                            }
                            className="h-11 bg-white border border-[#E5E7EB] rounded-[10px] px-2 text-[12px] font-semibold focus:outline-none focus:border-[#0F172A]"
                          >
                            <option value="none">None</option>
                            <option value="fixed">₹</option>
                            <option value="percent">%</option>
                          </select>
                          {line.discount_type !== 'none' && (
                            <input
                              type="number"
                              min="0"
                              max={line.discount_type === 'percent' ? 100 : undefined}
                              step="0.01"
                              value={line.discount_value}
                              onChange={(e) =>
                                handleLineChange(line.tempId, 'discount_value', e.target.value)
                              }
                              className="w-full h-11 bg-white border border-[#E5E7EB] rounded-[10px] px-2.5 text-[12px] tabular-nums focus:outline-none focus:border-[#0F172A]"
                            />
                          )}
                        </div>
                      </div>

                      {/* Line Total */}
                      <div className="md:col-span-2 flex flex-col md:items-end justify-center pt-1">
                        <span className="text-[11px] font-semibold text-[#64748B]">Line Total</span>
                        <span className="text-[15px] font-bold text-[#0F172A] tabular-nums mt-1">
                          {formatINR(line.lineTotal)}
                        </span>
                        {line.discountAmount > 0 && (
                          <span className="text-[10px] text-[#16A34A] tabular-nums">
                            Saved {formatINR(line.discountAmount)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 4. Overall Discount, Notes & Totals Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-7 bg-white rounded-[16px] border border-[#E5E7EB] p-4 sm:p-5 shadow-sm space-y-3">
              <h3 className="text-[14px] font-bold text-[#0F172A]">4. Discounts, Notes &amp; Terms</h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                    Overall Discount Type
                  </label>
                  <CustomSelect
                    id="editor-overall-discount-type"
                    value={overallDiscountType}
                    onChange={(val) => {
                      setOverallDiscountType(val);
                      if (val === 'none') setOverallDiscountValue('0');
                    }}
                    options={[
                      { value: 'none', label: 'No Overall Discount' },
                      { value: 'fixed', label: 'Fixed Amount (₹)' },
                      { value: 'percent', label: 'Percentage (%)' },
                    ]}
                  />
                </div>
                {overallDiscountType !== 'none' && (
                  <div>
                    <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                      Discount Value ({overallDiscountType === 'percent' ? '%' : '₹'})
                    </label>
                    <input
                      id="editor-overall-discount-value"
                      type="number"
                      min="0"
                      max={overallDiscountType === 'percent' ? 100 : undefined}
                      step="0.01"
                      value={overallDiscountValue}
                      onChange={(e) => setOverallDiscountValue(e.target.value)}
                      className="w-full h-11 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] px-3 text-[13px] font-semibold tabular-nums focus:outline-none focus:border-[#0F172A]"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                  Invoice Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Delivery instructions, vehicle number, PO reference…"
                  className="w-full bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] p-3 text-[13px] focus:outline-none focus:border-[#0F172A]"
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                  Terms &amp; Conditions
                </label>
                <textarea
                  rows={3}
                  value={termsAndConditions}
                  onChange={(e) => setTermsAndConditions(e.target.value)}
                  className="w-full bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] p-3 text-[13px] focus:outline-none focus:border-[#0F172A]"
                />
              </div>
            </div>

            <div className="lg:col-span-5 bg-white rounded-[16px] border border-[#E5E7EB] p-4 sm:p-5 shadow-sm space-y-3">
              <h3 className="text-[14px] font-bold text-[#0F172A]">Invoice Summary</h3>
              <div className="space-y-2 text-[13px]">
                <div className="flex items-center justify-between">
                  <span className="text-[#64748B]">Items Gross</span>
                  <span className="font-semibold tabular-nums">{formatINR(totals.grossAmount)}</span>
                </div>
                {totals.itemDiscountTotal > 0 && (
                  <div className="flex items-center justify-between text-[#16A34A]">
                    <span>Item Discounts</span>
                    <span className="font-semibold tabular-nums">
                      -{formatINR(totals.itemDiscountTotal)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between pt-2 border-t border-[#F1F5F9]">
                  <span className="text-[#64748B]">Subtotal</span>
                  <span className="font-semibold tabular-nums">{formatINR(totals.subtotal)}</span>
                </div>
                {totals.overallDiscountAmount > 0 && (
                  <div className="flex items-center justify-between text-[#16A34A]">
                    <span>Overall Discount</span>
                    <span className="font-semibold tabular-nums">
                      -{formatINR(totals.overallDiscountAmount)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between text-[12px] text-[#64748B]">
                  <span>GST / Tax</span>
                  <span>₹0.00 (Disabled)</span>
                </div>
                <div className="flex items-center justify-between pt-3 border-t-2 border-[#0F172A] text-[18px] font-heading font-bold text-[#0F172A]">
                  <span>Final Total</span>
                  <span className="tabular-nums">{formatINR(totals.totalAmount)}</span>
                </div>
              </div>

              <div className="pt-3 flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  disabled={saving || issuing}
                  onClick={handleSaveDraft}
                  className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[12px] border border-[#E5E7EB] bg-white text-[#0F172A] text-[13px] font-semibold hover:bg-[#F8FAFC] disabled:opacity-50"
                >
                  {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                  Save Draft
                </button>
                <button
                  type="button"
                  disabled={saving || issuing}
                  onClick={handleOpenIssueConfirm}
                  className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[12px] bg-[#DC2626] text-white text-[13px] font-semibold hover:bg-[#b91c1c] disabled:opacity-50"
                >
                  <Send size={15} />
                  Issue Invoice
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* A4 Live Preview Modal */}
      <AnimatePresence>
        {showPreviewModal && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowPreviewModal(false)}
              className="fixed inset-0 bg-black/60 z-50 no-print"
            />
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 16 }}
              className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-6 pointer-events-none"
            >
              <div className="bg-[#F1F5F9] rounded-[20px] border border-[#E5E7EB] shadow-2xl w-full max-w-[900px] max-h-[92vh] flex flex-col overflow-hidden pointer-events-auto">
                <div className="no-print flex items-center justify-between px-5 py-3.5 bg-white border-b border-[#E5E7EB]">
                  <div>
                    <h3 className="text-[15px] font-bold text-[#0F172A]">A4 Draft Preview</h3>
                    <p className="text-[11px] text-[#64748B]">
                      Canonical 210 × 297 mm layout
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPreviewModal(false)}
                    className="p-2 rounded-[10px] text-[#64748B] hover:bg-[#F1F5F9]"
                  >
                    <X size={18} />
                  </button>
                </div>
                <div className="p-3 sm:p-5 overflow-y-auto">
                  <InvoiceA4Preview
                    invoice={previewInvoiceObj}
                    items={previewItems}
                    business={selectedBusiness}
                    theme={selectedTheme}
                    responsiveScale
                  />
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Issue Confirmation Modal */}
      <AnimatePresence>
        {showIssueConfirmModal && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => !issuing && setShowIssueConfirmModal(false)}
              className="fixed inset-0 bg-black/55 z-50"
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 pointer-events-none"
            >
              <div className="bg-white rounded-t-[24px] sm:rounded-[20px] border border-[#E5E7EB] shadow-2xl w-full max-w-[520px] max-h-[90vh] flex flex-col overflow-hidden pointer-events-auto">
                <div className="px-6 pt-5 pb-4 border-b border-[#F1F5F9] flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-[12px] bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-center shrink-0">
                      <Boxes size={20} className="text-[#DC2626]" />
                    </div>
                    <div>
                      <h3 className="text-[16px] font-bold text-[#0F172A]">
                        Confirm &amp; Issue Invoice
                      </h3>
                      <p className="text-[12px] text-[#64748B]">
                        Generates official invoice number &amp; deducts inventory atomically
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={issuing}
                    onClick={() => setShowIssueConfirmModal(false)}
                    className="p-1.5 rounded-[8px] text-[#64748B] hover:bg-[#F1F5F9]"
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className="p-6 overflow-y-auto space-y-4 text-[13px]">
                  <div className="bg-[#F8FAFC] border border-[#E5E7EB] rounded-[12px] p-3.5 space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-[#64748B]">Legal Seller:</span>
                      <span className="font-bold text-[#0F172A]">{selectedBusiness?.name}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#64748B]">Customer:</span>
                      <span className="font-semibold text-[#0F172A]">
                        {isWalkIn ? customerName.trim() || 'Walk-in Customer' : customerName.trim()}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#64748B]">Grand Total:</span>
                      <span className="font-bold text-[#0F172A] tabular-nums">
                        {formatINR(totals.totalAmount)}
                      </span>
                    </div>
                  </div>

                  <div>
                    <p className="text-[12px] font-bold text-[#0F172A] mb-2">
                      Stock to deduct from Inventory:
                    </p>
                    <div className="divide-y divide-[#F1F5F9] border border-[#E5E7EB] rounded-[12px] overflow-hidden">
                      {computedLines.map((l) => (
                        <div
                          key={l.tempId}
                          className="px-3.5 py-2 flex items-center justify-between gap-2 bg-white text-[12px]"
                        >
                          <span className="font-medium text-[#0F172A] truncate">
                            {l.product_name_snapshot}
                          </span>
                          <span className="font-mono font-bold text-[#DC2626] shrink-0">
                            -{l.parsedQty} {l.stock_unit_snapshot}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <p className="text-[11px] text-[#64748B] leading-relaxed">
                    Once issued, this invoice becomes immutable (cannot be edited or deleted) and
                    retains a permanent snapshot of the business profile and design template.
                  </p>
                </div>

                <div className="px-6 py-4 border-t border-[#F1F5F9] bg-[#F8FAFC] flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    disabled={issuing}
                    onClick={() => setShowIssueConfirmModal(false)}
                    className="h-10 px-4 rounded-[10px] border border-[#E5E7EB] bg-white text-[13px] font-semibold text-[#374151]"
                  >
                    Cancel
                  </button>
                  <button
                    id="confirm-issue-invoice-btn"
                    type="button"
                    disabled={issuing}
                    onClick={handleConfirmIssue}
                    className="h-10 px-5 rounded-[10px] bg-[#DC2626] text-white text-[13px] font-semibold hover:bg-[#b91c1c] inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {issuing ? (
                      <>
                        <Loader2 size={15} className="animate-spin" />
                        Issuing…
                      </>
                    ) : (
                      <>
                        <Send size={15} />
                        Confirm &amp; Issue
                      </>
                    )}
                  </button>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </AdminLayout>
  );
};

export default InvoiceEditor;
