import { supabase } from '../../../lib/supabase';
import { createClientRequestId } from './invoiceCalculations';

const ALLOWED_ASSET_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_ASSET_BYTES = 5 * 1024 * 1024;

/**
 * Resize and convert an image file to WebP (preserving transparency) before uploading.
 */
function processInvoiceAssetImage(file, maxDimension = 1200) {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_ASSET_MIME_TYPES.includes(file.type)) {
      reject(new Error('Only JPEG, PNG, and WebP images are supported.'));
      return;
    }
    if (file.size > MAX_ASSET_BYTES) {
      reject(new Error('Image must be 5 MB or smaller.'));
      return;
    }

    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target.result;
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > height && width > maxDimension) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else if (height >= width && height > maxDimension) {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            if (blob) resolve(blob);
            else reject(new Error('Image compression failed.'));
          },
          'image/webp',
          0.88
        );
      };
      img.onerror = () => reject(new Error('Failed to load image for processing.'));
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
  });
}

export async function uploadInvoiceAsset(file, folder = 'logos') {
  const blob = await processInvoiceAssetImage(file);
  const safeFolder = String(folder).replace(/[^a-z0-9_-]/gi, '') || 'misc';
  const filename = `${safeFolder}/${Date.now()}-${Math.random().toString(36).slice(2, 9)}.webp`;

  const { error: uploadError } = await supabase.storage
    .from('invoice-assets')
    .upload(filename, blob, {
      contentType: 'image/webp',
      upsert: false,
    });

  if (uploadError) {
    throw new Error(uploadError.message || 'Failed to upload invoice asset.');
  }

  const { data } = supabase.storage.from('invoice-assets').getPublicUrl(filename);
  return data.publicUrl;
}

export async function fetchBusinessProfiles() {
  const { data, error } = await supabase
    .from('business_profiles')
    .select('*')
    .order('code', { ascending: true });

  if (error) throw error;
  return data ?? [];
}

export async function updateBusinessProfile(businessProfileId, payload) {
  const { data, error } = await supabase.rpc('update_business_profile', {
    p_business_profile_id: businessProfileId,
    p_payload: payload,
  });

  if (error) {
    throw new Error(error.message || 'Failed to update business profile.');
  }
  return data;
}

export async function fetchInvoiceThemes(businessProfileId = null) {
  let query = supabase
    .from('invoice_themes')
    .select('*')
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: true });

  if (businessProfileId) {
    query = query.eq('business_profile_id', businessProfileId);
  }

  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

export async function saveInvoiceTheme(theme) {
  const payload = {
    business_profile_id: theme.business_profile_id,
    name: String(theme.name || '').trim(),
    template_key: theme.template_key || 'custom',
    primary_color: theme.primary_color || '#0F172A',
    accent_color: theme.accent_color || '#DC2626',
    text_color: theme.text_color || '#111827',
    muted_color: theme.muted_color || '#64748B',
    surface_color: theme.surface_color || '#F8FAFC',
    font_family: theme.font_family || 'manrope',
    logo_url: theme.logo_url || null,
    logo_position: theme.logo_position || 'left',
    signature_url: theme.signature_url || null,
    signature_position: theme.signature_position || 'right',
    signature_label: String(theme.signature_label || 'Authorised Signatory').trim(),
    background_image_url: theme.background_image_url || null,
    background_opacity: Number(theme.background_opacity ?? 0.08),
    watermark_logo_url: theme.watermark_logo_url || null,
    watermark_opacity: Number(theme.watermark_opacity ?? 0.06),
    watermark_size: Number(theme.watermark_size ?? 260),
    watermark_position: theme.watermark_position || 'center',
    header_text: theme.header_text || null,
    footer_text: theme.footer_text || null,
    terms_and_conditions: theme.terms_and_conditions || null,
    show_bank_details: Boolean(theme.show_bank_details ?? true),
    show_upi_details: Boolean(theme.show_upi_details ?? true),
    show_sku_column: Boolean(theme.show_sku_column ?? true),
  };

  if (theme.id) {
    const { data, error } = await supabase
      .from('invoice_themes')
      .update(payload)
      .eq('id', theme.id)
      .select()
      .single();

    if (error) throw new Error(error.message || 'Failed to update invoice theme.');
    return data;
  }

  const { data, error } = await supabase
    .from('invoice_themes')
    .insert({ ...payload, is_default: false })
    .select()
    .single();

  if (error) throw new Error(error.message || 'Failed to create invoice theme.');
  return data;
}

export async function setDefaultInvoiceTheme(themeId) {
  const { data, error } = await supabase.rpc('set_default_invoice_theme', {
    p_theme_id: themeId,
  });

  if (error) throw new Error(error.message || 'Failed to set default theme.');
  return data;
}

export async function deleteInvoiceTheme(themeId) {
  const { error } = await supabase
    .from('invoice_themes')
    .delete()
    .eq('id', themeId);

  if (error) throw new Error(error.message || 'Failed to delete invoice theme.');
  return true;
}

export async function fetchInvoices() {
  const { data, error } = await supabase
    .from('invoices')
    .select(
      'id, business_profile_id, theme_id, invoice_number, financial_year, status, payment_status, invoice_date, due_date, is_walk_in, customer_name, customer_phone, subtotal, overall_discount_amount, total_amount, amount_received, outstanding_amount, stock_deducted, stock_restored, issued_at, cancelled_at, created_at, business_profiles(id, code, name, invoice_prefix)'
    )
    .order('invoice_date', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data ?? [];
}

export async function fetchInvoiceDetail(invoiceId) {
  const [invoiceRes, itemsRes, paymentsRes, auditRes] = await Promise.all([
    supabase
      .from('invoices')
      .select('*, business_profiles(*), invoice_themes(*)')
      .eq('id', invoiceId)
      .maybeSingle(),
    supabase
      .from('invoice_items')
      .select('*')
      .eq('invoice_id', invoiceId)
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true }),
    supabase
      .from('invoice_payments')
      .select('*')
      .eq('invoice_id', invoiceId)
      .order('payment_date', { ascending: false })
      .order('created_at', { ascending: false }),
    supabase
      .from('invoice_audit_logs')
      .select('*')
      .eq('invoice_id', invoiceId)
      .order('created_at', { ascending: false }),
  ]);

  if (invoiceRes.error) throw invoiceRes.error;
  if (!invoiceRes.data) return null;
  if (itemsRes.error) throw itemsRes.error;
  if (paymentsRes.error) throw paymentsRes.error;
  if (auditRes.error) throw auditRes.error;

  return {
    invoice: invoiceRes.data,
    items: itemsRes.data ?? [],
    payments: paymentsRes.data ?? [],
    auditLogs: auditRes.data ?? [],
  };
}

export async function fetchSelectableProducts() {
  const { data, error } = await supabase
    .from('products')
    .select(
      'id, name, sku, stock_unit, price, purchase_price, image_url, is_active, archived_at, inventory_balances(quantity, low_stock_threshold)'
    )
    .is('archived_at', null)
    .order('name', { ascending: true });

  if (error) throw error;

  return (data ?? []).map((p) => {
    const bal = Array.isArray(p.inventory_balances)
      ? p.inventory_balances[0]
      : p.inventory_balances;
    return {
      id: p.id,
      name: p.name,
      sku: p.sku,
      stock_unit: p.stock_unit || 'pcs',
      price: p.price !== null && p.price !== undefined ? Number(p.price) : null,
      image_url: p.image_url,
      is_active: p.is_active ?? true,
      available_quantity: bal?.quantity ?? 0,
      low_stock_threshold: bal?.low_stock_threshold ?? 0,
    };
  });
}

export async function fetchSavedCustomersForAutofill() {
  const [invoiceCustRes, registeredCustRes] = await Promise.all([
    supabase
      .from('invoice_customers')
      .select('id, name, phone, email, billing_address, gstin, updated_at')
      .order('updated_at', { ascending: false })
      .limit(200),
    supabase
      .from('customers')
      .select('id, full_name, email, phone, customer_addresses(address_line_1, address_line_2, area, city, state, pincode)')
      .order('created_at', { ascending: false })
      .limit(200),
  ]);

  const saved = (invoiceCustRes.error ? [] : invoiceCustRes.data ?? []).map((c) => ({
    key: `inv-${c.id}`,
    source: 'invoice_customers',
    invoice_customer_id: c.id,
    name: c.name,
    phone: c.phone || '',
    email: c.email || '',
    address: c.billing_address || '',
    gstin: c.gstin || '',
  }));

  const registered = (registeredCustRes.error ? [] : registeredCustRes.data ?? [])
    .filter((c) => Boolean(c.full_name))
    .map((c) => {
      const addr = Array.isArray(c.customer_addresses)
        ? c.customer_addresses[0]
        : c.customer_addresses;
      const formattedAddr = addr
        ? [addr.address_line_1, addr.address_line_2, addr.area, addr.city, addr.state, addr.pincode]
            .filter(Boolean)
            .join(', ')
        : '';
      return {
        key: `reg-${c.id}`,
        source: 'registered',
        invoice_customer_id: null,
        name: c.full_name,
        phone: c.phone || '',
        email: c.email || '',
        address: formattedAddr,
        gstin: '',
      };
    });

  return [...saved, ...registered];
}

export async function saveInvoiceDraft(payload) {
  const { data, error } = await supabase.rpc('save_invoice_draft', {
    p_payload: payload,
  });

  if (error) {
    throw new Error(error.message || 'Failed to save invoice draft.');
  }
  return data;
}

export async function issueInvoice(invoiceId, issueRequestId) {
  const { data, error } = await supabase.rpc('issue_invoice', {
    p_invoice_id: invoiceId,
    p_issue_request_id: issueRequestId || createClientRequestId(),
  });

  if (error) {
    throw new Error(error.message || 'Failed to issue invoice.');
  }
  return data;
}

export async function recordInvoicePayment({
  invoiceId,
  amount,
  paymentDate,
  paymentMethod,
  referenceNumber,
  notes,
  clientRequestId,
}) {
  const { data, error } = await supabase.rpc('record_invoice_payment', {
    p_invoice_id: invoiceId,
    p_amount: Number(amount),
    p_payment_date: paymentDate,
    p_payment_method: paymentMethod,
    p_reference_number: referenceNumber || null,
    p_notes: notes || null,
    p_client_request_id: clientRequestId || createClientRequestId(),
  });

  if (error) {
    throw new Error(error.message || 'Failed to record payment.');
  }
  return data;
}

export async function cancelInvoice({
  invoiceId,
  reason,
  confirmRestoreStock,
  cancelRequestId,
}) {
  const { data, error } = await supabase.rpc('cancel_invoice', {
    p_invoice_id: invoiceId,
    p_reason: reason,
    p_confirm_restore_stock: Boolean(confirmRestoreStock),
    p_cancel_request_id: cancelRequestId || createClientRequestId(),
  });

  if (error) {
    throw new Error(error.message || 'Failed to cancel invoice.');
  }
  return data;
}

export async function deleteInvoiceDraft(invoiceId) {
  const { data, error } = await supabase.rpc('delete_invoice_draft', {
    p_invoice_id: invoiceId,
  });

  if (error) {
    throw new Error(error.message || 'Failed to delete draft invoice.');
  }
  return data;
}
