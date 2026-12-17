import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Palette,
  Save,
  Plus,
  CheckCircle2,
  AlertCircle,
  Loader2,
  UploadCloud,
  Trash2,
  Star,
  Sparkles,
  Image as ImageIcon,
} from 'lucide-react';
import AdminLayout from '../../../layouts/AdminLayout';
import InvoiceA4Preview from './InvoiceA4Preview';
import {
  TEMPLATE_PRESETS,
  WATERMARK_POSITIONS,
  FONT_FAMILY_OPTIONS,
  POSITION_OPTIONS,
  getTodayISODate,
} from './invoiceCalculations';
import {
  fetchBusinessProfiles,
  fetchInvoiceThemes,
  saveInvoiceTheme,
  setDefaultInvoiceTheme,
  deleteInvoiceTheme,
  uploadInvoiceAsset,
} from './invoiceService';
import CustomSelect from '../inventory/CustomSelect';

const SAMPLE_ITEMS = [
  {
    id: 'sample-1',
    product_name_snapshot: 'Coca-Cola 250ml PET (Case of 24)',
    sku_snapshot: 'SHV-0001',
    stock_unit_snapshot: 'Carton',
    quantity: 12,
    unit_price: 420,
    master_unit_price: 420,
    discount_type: 'none',
    discount_value: 0,
    discount_amount: 0,
    line_gross: 5040,
    line_total: 5040,
  },
  {
    id: 'sample-2',
    product_name_snapshot: 'Bisleri 1L Mineral Water (Case of 12)',
    sku_snapshot: 'SHV-0004',
    stock_unit_snapshot: 'Carton',
    quantity: 20,
    unit_price: 185,
    master_unit_price: 190,
    discount_type: 'fixed',
    discount_value: 100,
    discount_amount: 100,
    line_gross: 3700,
    line_total: 3600,
  },
];

function AssetUploader({ id, label, value, folder, onUploaded, onClear, hint }) {
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState(null);

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    setErr(null);
    try {
      const url = await uploadInvoiceAsset(file, folder);
      onUploaded(url);
    } catch (error) {
      setErr(error.message || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-[12px] font-semibold text-[#374151]">
          {label}
        </label>
        {value && (
          <button
            type="button"
            onClick={onClear}
            className="text-[11px] font-semibold text-[#DC2626] hover:underline"
          >
            Remove
          </button>
        )}
      </div>

      <div className="flex items-center gap-3">
        {value ? (
          <img
            src={value}
            alt={label}
            className="w-12 h-12 rounded-[10px] object-contain border border-[#E5E7EB] bg-[#F8FAFC] p-1 shrink-0"
          />
        ) : (
          <div className="w-12 h-12 rounded-[10px] border border-dashed border-[#CBD5E1] bg-[#F8FAFC] flex items-center justify-center shrink-0">
            <ImageIcon size={18} className="text-[#94A3B8]" />
          </div>
        )}

        <label
          htmlFor={id}
          className="flex-1 min-h-[42px] px-3 py-2 rounded-[10px] border border-[#E5E7EB] bg-[#F8FAFC] hover:bg-[#F1F5F9] cursor-pointer flex items-center justify-center gap-2 text-[12px] font-semibold text-[#0F172A] transition-colors"
        >
          {uploading ? (
            <>
              <Loader2 size={14} className="animate-spin" />
              Uploading…
            </>
          ) : (
            <>
              <UploadCloud size={14} />
              {value ? 'Replace Image' : 'Upload PNG / JPG / WebP'}
            </>
          )}
          <input
            id={id}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            className="hidden"
          />
        </label>
      </div>
      {hint && <p className="text-[11px] text-[#64748B]">{hint}</p>}
      {err && <p className="text-[11px] text-[#DC2626] font-medium">{err}</p>}
    </div>
  );
}

function ColorPickerField({ id, label, value, onChange }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-[11px] font-semibold text-[#475569]">
        {label}
      </label>
      <div className="flex items-center gap-2 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-2.5 h-10">
        <input
          id={id}
          type="color"
          value={value || '#0F172A'}
          onChange={(e) => onChange(e.target.value)}
          className="w-6 h-6 rounded border-0 bg-transparent cursor-pointer p-0 shrink-0"
        />
        <input
          type="text"
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          className="w-full bg-transparent text-[12px] font-mono text-[#0F172A] focus:outline-none uppercase"
        />
      </div>
    </div>
  );
}

const InvoiceDesignStudio = () => {
  const navigate = useNavigate();

  const [businesses, setBusinesses] = useState([]);
  const [selectedBizId, setSelectedBizId] = useState('');
  const [themes, setThemes] = useState([]);
  const [selectedThemeId, setSelectedThemeId] = useState('');
  const [draftTheme, setDraftTheme] = useState(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  const loadStudio = useCallback(async (preferredBizId = null, preferredThemeId = null) => {
    setLoading(true);
    setError(null);
    try {
      const [bizList, themeList] = await Promise.all([
        fetchBusinessProfiles(),
        fetchInvoiceThemes(),
      ]);
      setBusinesses(bizList);
      setThemes(themeList);

      const targetBizId =
        preferredBizId ||
        (bizList.find((b) => b.code === 'shivaay_enterprise')?.id ?? bizList[0]?.id ?? '');
      setSelectedBizId(targetBizId);

      const bizThemes = themeList.filter((t) => t.business_profile_id === targetBizId);
      const chosenTheme =
        (preferredThemeId && bizThemes.find((t) => t.id === preferredThemeId)) ||
        bizThemes.find((t) => t.is_default) ||
        bizThemes[0] ||
        null;

      setSelectedThemeId(chosenTheme?.id || '');
      setDraftTheme(chosenTheme ? { ...chosenTheme } : null);
    } catch (err) {
      setError(err.message || 'Failed to load invoice design studio.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [bizList, themeList] = await Promise.all([
          fetchBusinessProfiles(),
          fetchInvoiceThemes(),
        ]);
        if (cancelled) return;
        setBusinesses(bizList);
        setThemes(themeList);

        const defaultBizId =
          bizList.find((b) => b.code === 'shivaay_enterprise')?.id ?? bizList[0]?.id ?? '';
        setSelectedBizId(defaultBizId);

        const bizThemes = themeList.filter((t) => t.business_profile_id === defaultBizId);
        const chosenTheme = bizThemes.find((t) => t.is_default) || bizThemes[0] || null;
        setSelectedThemeId(chosenTheme?.id || '');
        setDraftTheme(chosenTheme ? { ...chosenTheme } : null);
        setLoading(false);
      } catch (err) {
        if (!cancelled) {
          setError(err.message || 'Failed to load invoice design studio.');
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedBiz = useMemo(
    () => businesses.find((b) => b.id === selectedBizId) || null,
    [businesses, selectedBizId]
  );

  const bizThemes = useMemo(
    () => themes.filter((t) => t.business_profile_id === selectedBizId),
    [themes, selectedBizId]
  );

  const handleSelectBusiness = (bizId) => {
    setSelectedBizId(bizId);
    const list = themes.filter((t) => t.business_profile_id === bizId);
    const first = list.find((t) => t.is_default) || list[0] || null;
    setSelectedThemeId(first?.id || '');
    setDraftTheme(first ? { ...first } : null);
    setSuccessMsg(null);
    setError(null);
  };

  const handleSelectTheme = (themeId) => {
    setSelectedThemeId(themeId);
    const found = bizThemes.find((t) => t.id === themeId);
    if (found) setDraftTheme({ ...found });
    setSuccessMsg(null);
    setError(null);
  };

  const handleNewCustomTheme = () => {
    if (!selectedBiz) return;
    setSelectedThemeId('');
    setDraftTheme({
      business_profile_id: selectedBiz.id,
      name: `${selectedBiz.name} Custom ${bizThemes.length + 1}`,
      template_key: 'custom',
      is_default: false,
      primary_color: draftTheme?.primary_color || '#0F172A',
      accent_color: draftTheme?.accent_color || '#DC2626',
      text_color: '#111827',
      muted_color: '#64748B',
      surface_color: '#F8FAFC',
      font_family: draftTheme?.font_family || 'manrope',
      logo_url: draftTheme?.logo_url || null,
      logo_position: draftTheme?.logo_position || 'left',
      signature_url: draftTheme?.signature_url || null,
      signature_position: draftTheme?.signature_position || 'right',
      signature_label: draftTheme?.signature_label || 'Authorised Signatory',
      background_image_url: null,
      background_opacity: 0.08,
      watermark_logo_url: draftTheme?.watermark_logo_url || draftTheme?.logo_url || null,
      watermark_opacity: 0.06,
      watermark_size: 260,
      watermark_position: 'center',
      header_text: 'COMMERCIAL SALE INVOICE',
      footer_text: selectedBiz.default_footer || '',
      terms_and_conditions: selectedBiz.default_terms || '',
      show_bank_details: true,
      show_upi_details: true,
      show_sku_column: true,
    });
  };

  const handleApplyPreset = (preset) => {
    setDraftTheme((prev) => ({
      ...prev,
      template_key: preset.key,
      ...preset.defaults,
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!draftTheme || !draftTheme.name?.trim()) {
      setError('Theme name is required.');
      return;
    }

    setSaving(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const saved = await saveInvoiceTheme(draftTheme);
      setSuccessMsg(`Saved design "${saved.name}".`);
      await loadStudio(selectedBizId, saved.id);
    } catch (err) {
      setError(err.message || 'Failed to save design.');
    } finally {
      setSaving(false);
    }
  };

  const handleSetDefault = async () => {
    if (!draftTheme?.id) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await setDefaultInvoiceTheme(draftTheme.id);
      setSuccessMsg(`"${updated.name}" is now the default design for ${selectedBiz?.name}.`);
      await loadStudio(selectedBizId, updated.id);
    } catch (err) {
      setError(err.message || 'Failed to set default theme.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTheme = async () => {
    if (!draftTheme?.id) return;
    if (draftTheme.is_default || bizThemes.length <= 1) {
      setError('Cannot delete the default or only theme for a business.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await deleteInvoiceTheme(draftTheme.id);
      setSuccessMsg(`Deleted "${draftTheme.name}".`);
      await loadStudio(selectedBizId, null);
    } catch (err) {
      setError(err.message || 'Failed to delete theme.');
    } finally {
      setSaving(false);
    }
  };

  const sampleInvoice = useMemo(() => {
    const today = getTodayISODate();
    return {
      invoice_number: `${selectedBiz?.invoice_prefix || 'SHV'}/26-27/0042`,
      invoice_date: today,
      due_date: today,
      status: 'issued',
      payment_status: 'partial',
      is_walk_in: false,
      customer_name: 'Patel Super Mart',
      customer_phone: '+91 98250 12345',
      customer_address: 'Station Road, Ankleshwar, Gujarat 393001',
      gross_amount: 8740,
      item_discount_total: 100,
      subtotal: 8640,
      overall_discount_type: 'fixed',
      overall_discount_value: 140,
      overall_discount_amount: 140,
      tax_amount: 0,
      total_amount: 8500,
      amount_received: 5000,
      outstanding_amount: 3500,
      notes: 'Deliver before 5 PM at loading gate #2.',
    };
  }, [selectedBiz]);

  return (
    <AdminLayout pageTitle="Invoice Design Studio">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/admin/invoices')}
            className="w-10 h-10 rounded-[12px] bg-white border border-[#E5E7EB] flex items-center justify-center text-[#0F172A] hover:bg-[#F8FAFC] transition-colors shrink-0"
            aria-label="Back to Invoices"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-[#6B7280]">
              Templates &amp; Branding
            </p>
            <h2 className="text-[20px] sm:text-[24px] font-heading font-bold text-[#0F172A]">
              Invoice Design Studio
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            id="studio-new-theme-btn"
            type="button"
            onClick={handleNewCustomTheme}
            disabled={loading || !selectedBiz}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[12px] bg-white border border-[#E5E7EB] text-[13px] font-semibold text-[#0F172A] hover:bg-[#F8FAFC] transition-colors disabled:opacity-50"
          >
            <Plus size={15} />
            New Custom Design
          </button>
          <button
            id="studio-save-btn"
            type="button"
            onClick={handleSave}
            disabled={loading || saving || !draftTheme}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-[12px] bg-[#0F172A] text-white text-[13px] font-semibold hover:bg-[#1e293b] transition-colors shadow-sm disabled:opacity-50"
          >
            {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
            Save Design
          </button>
        </div>
      </div>

      {/* Banners */}
      {error && (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2.5 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-[14px] px-4 py-3 text-[13px] font-medium"
        >
          <AlertCircle size={17} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {successMsg && (
        <div className="mb-4 flex items-center gap-2.5 bg-[#F0FDF4] border border-[#86EFAC] text-[#166534] rounded-[14px] px-4 py-3 text-[13px] font-semibold">
          <CheckCircle2 size={17} className="shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-[16px] border border-[#E5E7EB] py-20 flex flex-col items-center justify-center gap-3">
          <Loader2 size={28} className="animate-spin text-[#0F172A]" />
          <p className="text-[13px] text-[#64748B]">Loading saved invoice designs…</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left Controls */}
          <form onSubmit={handleSave} className="xl:col-span-5 space-y-4">
            {/* Business & Saved Theme Selector */}
            <div className="bg-white rounded-[16px] border border-[#E5E7EB] p-4 sm:p-5 shadow-sm space-y-4">
              <div>
                <p className="text-[12px] font-bold uppercase tracking-wider text-[#64748B] mb-2">
                  1. Business Profile
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {businesses.map((biz) => {
                    const active = biz.id === selectedBizId;
                    return (
                      <button
                        key={biz.id}
                        type="button"
                        onClick={() => handleSelectBusiness(biz.id)}
                        className={`p-3 rounded-[12px] border text-left transition-all ${
                          active
                            ? 'bg-[#0F172A] text-white border-[#0F172A]'
                            : 'bg-[#F8FAFC] text-[#0F172A] border-[#E5E7EB] hover:bg-[#F1F5F9]'
                        }`}
                      >
                        <p className="text-[13px] font-bold truncate">{biz.name}</p>
                        <p
                          className={`text-[11px] mt-0.5 ${
                            active ? 'text-white/75' : 'text-[#64748B]'
                          }`}
                        >
                          {biz.is_gst_registered ? 'GST Profile (Disabled)' : 'Unregistered'}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[12px] font-bold uppercase tracking-wider text-[#64748B]">
                    2. Saved Designs ({bizThemes.length})
                  </p>
                  {draftTheme?.id && !draftTheme.is_default && (
                    <button
                      type="button"
                      onClick={handleSetDefault}
                      disabled={saving}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] hover:underline"
                    >
                      <Star size={12} />
                      Set Default
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {bizThemes.map((t) => {
                    const active = t.id === selectedThemeId;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handleSelectTheme(t.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] border text-[12px] font-semibold transition-all ${
                          active
                            ? 'bg-[#0F172A] text-white border-[#0F172A]'
                            : 'bg-[#F8FAFC] text-[#374151] border-[#E5E7EB] hover:bg-[#F1F5F9]'
                        }`}
                      >
                        <span>{t.name}</span>
                        {t.is_default && (
                          <span
                            className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                              active ? 'bg-white/20 text-white' : 'bg-[#DCFCE7] text-[#16A34A]'
                            }`}
                          >
                            Default
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {draftTheme && (
                <div className="pt-2 border-t border-[#F1F5F9] space-y-3">
                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <label
                        htmlFor="studio-theme-name"
                        className="block text-[12px] font-semibold text-[#374151] mb-1"
                      >
                        Design Name
                      </label>
                      <input
                        id="studio-theme-name"
                        type="text"
                        value={draftTheme.name || ''}
                        onChange={(e) =>
                          setDraftTheme((prev) => ({ ...prev, name: e.target.value }))
                        }
                        className="w-full h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 text-[13px] text-[#111827] focus:outline-none focus:border-[#0F172A]"
                      />
                    </div>
                    {draftTheme.id && !draftTheme.is_default && bizThemes.length > 1 && (
                      <button
                        type="button"
                        onClick={handleDeleteTheme}
                        disabled={saving}
                        className="h-10 px-3 rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] hover:bg-[#FEE2E2] transition-colors"
                        title="Delete custom design"
                        aria-label="Delete custom design"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>

                  {/* Quick Template Switcher */}
                  <div>
                    <p className="text-[12px] font-semibold text-[#374151] mb-1.5 flex items-center gap-1.5">
                      <Sparkles size={13} className="text-[#DC2626]" />
                      Apply Ready-Made Template Style
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      {TEMPLATE_PRESETS.map((preset) => {
                        const isMatch = draftTheme.template_key === preset.key;
                        return (
                          <button
                            key={preset.key}
                            type="button"
                            onClick={() => handleApplyPreset(preset)}
                            className={`p-2 rounded-[10px] border text-left transition-all ${
                              isMatch
                                ? 'border-[#0F172A] bg-[#F8FAFC] ring-1 ring-[#0F172A]'
                                : 'border-[#E5E7EB] hover:bg-[#F8FAFC]'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 mb-1">
                              <span
                                className="w-3 h-3 rounded-full"
                                style={{ backgroundColor: preset.defaults.primary_color }}
                              />
                              <span
                                className="w-3 h-3 rounded-full"
                                style={{ backgroundColor: preset.defaults.accent_color }}
                              />
                            </div>
                            <p className="text-[11px] font-bold text-[#0F172A] leading-tight">
                              {preset.name}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {draftTheme && (
              <>
                {/* Brand Colors & Typography */}
                <div className="bg-white rounded-[16px] border border-[#E5E7EB] p-4 sm:p-5 shadow-sm space-y-4">
                  <p className="text-[12px] font-bold uppercase tracking-wider text-[#64748B] flex items-center gap-1.5">
                    <Palette size={13} />
                    Brand Colors &amp; Typography
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <ColorPickerField
                      id="color-primary"
                      label="Primary"
                      value={draftTheme.primary_color}
                      onChange={(val) => setDraftTheme((p) => ({ ...p, primary_color: val }))}
                    />
                    <ColorPickerField
                      id="color-accent"
                      label="Accent"
                      value={draftTheme.accent_color}
                      onChange={(val) => setDraftTheme((p) => ({ ...p, accent_color: val }))}
                    />
                    <ColorPickerField
                      id="color-surface"
                      label="Surface"
                      value={draftTheme.surface_color}
                      onChange={(val) => setDraftTheme((p) => ({ ...p, surface_color: val }))}
                    />
                    <ColorPickerField
                      id="color-text"
                      label="Body Text"
                      value={draftTheme.text_color}
                      onChange={(val) => setDraftTheme((p) => ({ ...p, text_color: val }))}
                    />
                    <ColorPickerField
                      id="color-muted"
                      label="Muted Text"
                      value={draftTheme.muted_color}
                      onChange={(val) => setDraftTheme((p) => ({ ...p, muted_color: val }))}
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-[#374151] mb-1">
                      Invoice Font Family
                    </label>
                    <CustomSelect
                      id="studio-font-family"
                      value={draftTheme.font_family || 'manrope'}
                      onChange={(val) => setDraftTheme((p) => ({ ...p, font_family: val }))}
                      options={FONT_FAMILY_OPTIONS.map((f) => ({ value: f.value, label: f.label }))}
                    />
                  </div>
                </div>

                {/* Logo, Signature, Background & Watermark */}
                <div className="bg-white rounded-[16px] border border-[#E5E7EB] p-4 sm:p-5 shadow-sm space-y-4">
                  <p className="text-[12px] font-bold uppercase tracking-wider text-[#64748B]">
                    Logo, Signature &amp; Watermark
                  </p>

                  <AssetUploader
                    id="upload-logo"
                    label="Business Logo"
                    folder="logos"
                    value={draftTheme.logo_url}
                    onUploaded={(url) => setDraftTheme((p) => ({ ...p, logo_url: url }))}
                    onClear={() => setDraftTheme((p) => ({ ...p, logo_url: null }))}
                  />

                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                      Logo Alignment
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {POSITION_OPTIONS.map((pos) => (
                        <button
                          key={pos.value}
                          id={`studio-logo-pos-${pos.value}`}
                          type="button"
                          onClick={() => setDraftTheme((p) => ({ ...p, logo_position: pos.value }))}
                          className={`h-9 rounded-[9px] border text-[12px] font-semibold transition-all ${
                            (draftTheme.logo_position || 'left') === pos.value
                              ? 'bg-[#0F172A] text-white border-[#0F172A]'
                              : 'bg-[#F8FAFC] text-[#374151] border-[#E5E7EB] hover:bg-[#F1F5F9]'
                          }`}
                        >
                          {pos.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <AssetUploader
                    id="upload-signature"
                    label="Authorised Signature"
                    folder="signatures"
                    value={draftTheme.signature_url}
                    onUploaded={(url) => setDraftTheme((p) => ({ ...p, signature_url: url }))}
                    onClear={() => setDraftTheme((p) => ({ ...p, signature_url: null }))}
                    hint="Transparent PNG recommended for clean placement."
                  />

                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                      Signature Alignment
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {POSITION_OPTIONS.map((pos) => (
                        <button
                          key={pos.value}
                          id={`studio-sig-pos-${pos.value}`}
                          type="button"
                          onClick={() =>
                            setDraftTheme((p) => ({ ...p, signature_position: pos.value }))
                          }
                          className={`h-9 rounded-[9px] border text-[12px] font-semibold transition-all ${
                            (draftTheme.signature_position || 'right') === pos.value
                              ? 'bg-[#0F172A] text-white border-[#0F172A]'
                              : 'bg-[#F8FAFC] text-[#374151] border-[#E5E7EB] hover:bg-[#F1F5F9]'
                          }`}
                        >
                          {pos.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="studio-signatory-label"
                      className="block text-[12px] font-semibold text-[#374151] mb-1"
                    >
                      Signatory Label
                    </label>
                    <input
                      id="studio-signatory-label"
                      type="text"
                      value={draftTheme.signature_label || ''}
                      onChange={(e) =>
                        setDraftTheme((p) => ({ ...p, signature_label: e.target.value }))
                      }
                      className="w-full h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 text-[13px] focus:outline-none focus:border-[#0F172A]"
                    />
                  </div>

                  <div className="pt-3 border-t border-[#F1F5F9] space-y-3">
                    <AssetUploader
                      id="upload-background"
                      label="Page Background Image"
                      folder="backgrounds"
                      value={draftTheme.background_image_url}
                      onUploaded={(url) =>
                        setDraftTheme((p) => ({ ...p, background_image_url: url }))
                      }
                      onClear={() =>
                        setDraftTheme((p) => ({ ...p, background_image_url: null }))
                      }
                    />
                    {draftTheme.background_image_url && (
                      <div>
                        <div className="flex items-center justify-between text-[11px] font-semibold text-[#475569] mb-1">
                          <span>Background Opacity</span>
                          <span>{Math.round(Number(draftTheme.background_opacity ?? 0.08) * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min="0.02"
                          max="0.35"
                          step="0.01"
                          value={Number(draftTheme.background_opacity ?? 0.08)}
                          onChange={(e) =>
                            setDraftTheme((p) => ({
                              ...p,
                              background_opacity: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-[#0F172A]"
                        />
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-[#F1F5F9] space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-semibold text-[#374151]">
                        Faded Watermark Logo
                      </span>
                      {draftTheme.logo_url && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraftTheme((p) => ({ ...p, watermark_logo_url: p.logo_url }))
                          }
                          className="text-[11px] font-semibold text-[#2563EB] hover:underline"
                        >
                          Use Business Logo
                        </button>
                      )}
                    </div>

                    <AssetUploader
                      id="upload-watermark"
                      label="Watermark Image"
                      folder="watermarks"
                      value={draftTheme.watermark_logo_url}
                      onUploaded={(url) =>
                        setDraftTheme((p) => ({ ...p, watermark_logo_url: url }))
                      }
                      onClear={() =>
                        setDraftTheme((p) => ({ ...p, watermark_logo_url: null }))
                      }
                    />

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <div className="flex items-center justify-between text-[11px] font-semibold text-[#475569] mb-1">
                          <span>Opacity</span>
                          <span>{Math.round(Number(draftTheme.watermark_opacity ?? 0.06) * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min="0.02"
                          max="0.25"
                          step="0.01"
                          value={Number(draftTheme.watermark_opacity ?? 0.06)}
                          onChange={(e) =>
                            setDraftTheme((p) => ({
                              ...p,
                              watermark_opacity: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-[#0F172A]"
                        />
                      </div>
                      <div>
                        <div className="flex items-center justify-between text-[11px] font-semibold text-[#475569] mb-1">
                          <span>Size</span>
                          <span>{Number(draftTheme.watermark_size ?? 260)}px</span>
                        </div>
                        <input
                          type="range"
                          min="80"
                          max="480"
                          step="10"
                          value={Number(draftTheme.watermark_size ?? 260)}
                          onChange={(e) =>
                            setDraftTheme((p) => ({
                              ...p,
                              watermark_size: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-[#0F172A]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                        Watermark Position
                      </label>
                      <CustomSelect
                        id="studio-watermark-position"
                        value={draftTheme.watermark_position || 'center'}
                        onChange={(val) =>
                          setDraftTheme((p) => ({ ...p, watermark_position: val }))
                        }
                        options={WATERMARK_POSITIONS}
                      />
                    </div>
                  </div>
                </div>

                {/* Header, Footer, Terms & Toggles */}
                <div className="bg-white rounded-[16px] border border-[#E5E7EB] p-4 sm:p-5 shadow-sm space-y-3">
                  <p className="text-[12px] font-bold uppercase tracking-wider text-[#64748B]">
                    Header, Footer &amp; Terms
                  </p>
                  <div>
                    <label
                      htmlFor="studio-header-text"
                      className="block text-[12px] font-semibold text-[#374151] mb-1"
                    >
                      Document Header Title
                    </label>
                    <input
                      id="studio-header-text"
                      type="text"
                      value={draftTheme.header_text || ''}
                      onChange={(e) =>
                        setDraftTheme((p) => ({ ...p, header_text: e.target.value }))
                      }
                      className="w-full h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 text-[13px] focus:outline-none focus:border-[#0F172A]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="studio-footer-text"
                      className="block text-[12px] font-semibold text-[#374151] mb-1"
                    >
                      Footer Note
                    </label>
                    <input
                      id="studio-footer-text"
                      type="text"
                      value={draftTheme.footer_text || ''}
                      onChange={(e) =>
                        setDraftTheme((p) => ({ ...p, footer_text: e.target.value }))
                      }
                      className="w-full h-10 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] px-3 text-[13px] focus:outline-none focus:border-[#0F172A]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="studio-terms-text"
                      className="block text-[12px] font-semibold text-[#374151] mb-1"
                    >
                      Terms &amp; Conditions
                    </label>
                    <textarea
                      id="studio-terms-text"
                      rows={3}
                      value={draftTheme.terms_and_conditions || ''}
                      onChange={(e) =>
                        setDraftTheme((p) => ({ ...p, terms_and_conditions: e.target.value }))
                      }
                      className="w-full bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] p-3 text-[13px] focus:outline-none focus:border-[#0F172A]"
                    />
                  </div>

                  <div className="pt-2 space-y-2">
                    {[
                      { key: 'show_bank_details', label: 'Show Bank Details on Invoice' },
                      { key: 'show_upi_details', label: 'Show UPI ID on Invoice' },
                      { key: 'show_sku_column', label: 'Show SKU Column in Line Items' },
                    ].map((opt) => (
                      <label
                        key={opt.key}
                        className="flex items-center gap-2.5 text-[13px] font-medium text-[#374151] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={draftTheme[opt.key] !== false}
                          onChange={(e) =>
                            setDraftTheme((p) => ({ ...p, [opt.key]: e.target.checked }))
                          }
                          className="w-4 h-4 rounded border-[#CBD5E1] accent-[#0F172A]"
                        />
                        {opt.label}
                      </label>
                    ))}
                  </div>
                </div>
              </>
            )}
          </form>

          {/* Right Live A4 Preview */}
          <div className="xl:col-span-7 xl:sticky xl:top-[84px]">
            <div className="bg-white rounded-[16px] border border-[#E5E7EB] p-3 sm:p-5 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-[14px] font-bold text-[#0F172A]">Live A4 Preview</h3>
                  <p className="text-[11px] text-[#64748B]">
                    Issued invoices retain an immutable snapshot of this design.
                  </p>
                </div>
                <span className="text-[11px] font-mono bg-[#F1F5F9] text-[#475569] px-2.5 py-1 rounded-full">
                  210 × 297 mm
                </span>
              </div>
              <div className="bg-[#F1F5F9] rounded-[12px] p-2 sm:p-4">
                <InvoiceA4Preview
                  invoice={sampleInvoice}
                  items={SAMPLE_ITEMS}
                  business={selectedBiz}
                  theme={draftTheme}
                  responsiveScale
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  );
};

export default InvoiceDesignStudio;
