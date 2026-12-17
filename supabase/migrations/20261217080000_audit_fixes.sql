-- =============================================================================
-- Migration: audit_fixes
-- Branch:    feature/standalone-invoice-management
-- Purpose:
--   1. Ensure product-images storage bucket exists idempotently (safe on hosted).
--   2. Fix delete_invoice_draft() so deleting a draft invoice with line items
--      and draft audit logs succeeds cleanly without weakening immutability on
--      issued/cancelled invoices, invoice_payments, or non-draft audit logs.
--   3. Add font_family, logo_position, and signature_position to invoice_themes
--      with backwards-compatible defaults, and include them in issue_invoice()
--      theme snapshots.
-- =============================================================================

-- 1. Idempotent product-images bucket creation (for local / fresh environments; no-op on hosted)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'product-images',
  'product-images',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

-- 2. Allow deleting audit log entries ONLY for draft invoices inside delete_invoice_draft()
CREATE OR REPLACE FUNCTION public.prevent_invoice_ledger_mutation()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
AS $$
BEGIN
  IF TG_TABLE_NAME = 'invoice_audit_logs'
     AND TG_OP = 'DELETE'
     AND current_setting('app.invoice_draft_delete_active', true) = 'true' THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.invoices
      WHERE id = OLD.invoice_id
        AND status <> 'draft'
    ) THEN
      RETURN OLD;
    END IF;
  END IF;

  RAISE EXCEPTION '% is append-only and cannot be updated or deleted', TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_invoice_ledger_mutation() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.prevent_invoice_ledger_mutation() TO postgres;

CREATE OR REPLACE FUNCTION public.delete_invoice_draft(
  p_invoice_id uuid
)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  v_invoice public.invoices;
BEGIN
  PERFORM public.assert_invoice_admin();

  IF p_invoice_id IS NULL THEN
    RAISE EXCEPTION 'invoice_id is required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_invoice
  FROM public.invoices
  WHERE id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Draft invoice not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_invoice.status <> 'draft' THEN
    RAISE EXCEPTION 'Only draft invoices can be deleted. Issued invoices must be cancelled.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('app.invoice_draft_delete_active', 'true', true);

  -- Delete children while parent draft still exists so immutability triggers verify status = 'draft'
  DELETE FROM public.invoice_items WHERE invoice_id = p_invoice_id;
  DELETE FROM public.invoice_audit_logs WHERE invoice_id = p_invoice_id;
  DELETE FROM public.invoices WHERE id = p_invoice_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_invoice_draft(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.delete_invoice_draft(uuid) TO authenticated, postgres;

-- 3. Add typography, logo positioning, and signature positioning to invoice_themes
ALTER TABLE public.invoice_themes
  ADD COLUMN IF NOT EXISTS font_family        text NOT NULL DEFAULT 'manrope',
  ADD COLUMN IF NOT EXISTS logo_position      text NOT NULL DEFAULT 'left',
  ADD COLUMN IF NOT EXISTS signature_position text NOT NULL DEFAULT 'right';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'invoice_themes_font_family_check'
      AND conrelid = 'public.invoice_themes'::regclass
  ) THEN
    ALTER TABLE public.invoice_themes
      ADD CONSTRAINT invoice_themes_font_family_check
      CHECK (font_family IN ('manrope', 'space_grotesk', 'classic_serif', 'system_sans'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'invoice_themes_logo_position_check'
      AND conrelid = 'public.invoice_themes'::regclass
  ) THEN
    ALTER TABLE public.invoice_themes
      ADD CONSTRAINT invoice_themes_logo_position_check
      CHECK (logo_position IN ('left', 'center', 'right'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'invoice_themes_signature_position_check'
      AND conrelid = 'public.invoice_themes'::regclass
  ) THEN
    ALTER TABLE public.invoice_themes
      ADD CONSTRAINT invoice_themes_signature_position_check
      CHECK (signature_position IN ('left', 'center', 'right'));
  END IF;
END;
$$;

-- 4. Update issue_invoice() so v_theme_snapshot includes font_family, logo_position, signature_position
CREATE OR REPLACE FUNCTION public.issue_invoice(
  p_invoice_id       uuid,
  p_issue_request_id uuid
)
  RETURNS public.invoices
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  v_user_id          uuid;
  v_invoice          public.invoices;
  v_existing_req     public.invoices;
  v_biz              public.business_profiles;
  v_theme            public.invoice_themes;
  v_fy               text;
  v_seq_num          integer;
  v_invoice_number   text;
  v_item             record;
  v_movement         public.inventory_movements;
  v_move_req_id      uuid;
  v_biz_snapshot     jsonb;
  v_theme_snapshot   jsonb;
  v_result           public.invoices;
BEGIN
  v_user_id := public.assert_invoice_admin();

  IF p_invoice_id IS NULL THEN
    RAISE EXCEPTION 'invoice_id is required' USING ERRCODE = '22023';
  END IF;

  IF p_issue_request_id IS NULL THEN
    RAISE EXCEPTION 'issue_request_id is required' USING ERRCODE = '22023';
  END IF;

  -- Serialize concurrent issue attempts sharing the same request ID or invoice ID
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_issue_request_id::text, 1)
  );
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_invoice_id::text, 2)
  );

  -- Idempotency check by issue_request_id
  SELECT * INTO v_existing_req
  FROM public.invoices
  WHERE issue_request_id = p_issue_request_id;

  IF FOUND THEN
    IF v_existing_req.id <> p_invoice_id THEN
      RAISE EXCEPTION 'Idempotency conflict: issue_request_id already used for a different invoice'
        USING ERRCODE = '23505';
    END IF;
    RETURN v_existing_req;
  END IF;

  -- Lock invoice row
  SELECT * INTO v_invoice
  FROM public.invoices
  WHERE id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_invoice.status = 'issued' THEN
    RAISE EXCEPTION 'Invoice % has already been issued', v_invoice.invoice_number
      USING ERRCODE = '23505';
  END IF;

  IF v_invoice.status = 'cancelled' THEN
    RAISE EXCEPTION 'Cancelled invoices cannot be issued' USING ERRCODE = '22023';
  END IF;

  IF v_invoice.stock_deducted THEN
    RAISE EXCEPTION 'Stock has already been deducted for this invoice' USING ERRCODE = '23505';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.invoice_items WHERE invoice_id = v_invoice.id) THEN
    RAISE EXCEPTION 'Cannot issue an invoice without line items' USING ERRCODE = '22023';
  END IF;

  -- Lock and validate business profile
  SELECT * INTO v_biz
  FROM public.business_profiles
  WHERE id = v_invoice.business_profile_id
  FOR SHARE;

  IF NOT FOUND OR NOT v_biz.is_active THEN
    RAISE EXCEPTION 'Business profile is inactive or missing' USING ERRCODE = '22023';
  END IF;

  -- Enforce GST rules: Shivaay never GST; Siddhi GST disabled until accountant confirmation
  IF NOT v_biz.gst_enabled AND v_invoice.tax_amount <> 0 THEN
    RAISE EXCEPTION 'GST cannot be charged for % while tax issuance is disabled', v_biz.name
      USING ERRCODE = '22023';
  END IF;

  -- Resolve theme snapshot (selected theme or default for business)
  IF v_invoice.theme_id IS NOT NULL THEN
    SELECT * INTO v_theme
    FROM public.invoice_themes
    WHERE id = v_invoice.theme_id AND business_profile_id = v_biz.id;
  END IF;

  IF v_theme.id IS NULL THEN
    SELECT * INTO v_theme
    FROM public.invoice_themes
    WHERE business_profile_id = v_biz.id AND is_default = true
    LIMIT 1;
  END IF;

  -- Generate concurrency-safe invoice number per business + Indian FY
  v_fy := public.get_indian_financial_year(v_invoice.invoice_date);

  INSERT INTO public.invoice_sequences (business_profile_id, financial_year, last_number)
  VALUES (v_biz.id, v_fy, 0)
  ON CONFLICT (business_profile_id, financial_year) DO NOTHING;

  SELECT last_number INTO v_seq_num
  FROM public.invoice_sequences
  WHERE business_profile_id = v_biz.id
    AND financial_year = v_fy
  FOR UPDATE;

  v_seq_num := v_seq_num + 1;

  UPDATE public.invoice_sequences
  SET last_number = v_seq_num
  WHERE business_profile_id = v_biz.id
    AND financial_year = v_fy;

  v_invoice_number := v_biz.invoice_prefix || '/' || v_fy || '/' ||
    lpad(v_seq_num::text, GREATEST(4, length(v_seq_num::text)), '0');

  -- Activate trusted invoice RPC context for record_inventory_movement & item movement linking
  PERFORM set_config('app.invoice_rpc_active', 'true', true);

  -- Deduct stock for every line in deterministic product_id order to prevent deadlocks.
  FOR v_item IN
    SELECT ii.*
    FROM public.invoice_items ii
    WHERE ii.invoice_id = v_invoice.id
    ORDER BY ii.product_id ASC, ii.sort_order ASC, ii.id ASC
  LOOP
    v_move_req_id := md5('invoice_issue:' || v_invoice.id::text || ':' || v_item.id::text)::uuid;

    SELECT * INTO v_movement
    FROM public.record_inventory_movement(
      v_item.product_id,
      'invoice_sale',
      -v_item.quantity,
      'Invoice ' || v_invoice_number || ' issued (' || v_invoice.customer_name || ')',
      v_move_req_id
    );

    UPDATE public.invoice_items
    SET issue_movement_id = v_movement.id
    WHERE id = v_item.id;
  END LOOP;

  -- Freeze immutable snapshots of business profile and design theme
  v_biz_snapshot := jsonb_build_object(
    'id', v_biz.id,
    'code', v_biz.code,
    'name', v_biz.name,
    'legal_name', v_biz.legal_name,
    'tagline', v_biz.tagline,
    'address_line1', v_biz.address_line1,
    'address_line2', v_biz.address_line2,
    'city', v_biz.city,
    'state', v_biz.state,
    'pincode', v_biz.pincode,
    'phone', v_biz.phone,
    'email', v_biz.email,
    'website', v_biz.website,
    'gstin', CASE WHEN v_biz.gst_enabled THEN v_biz.gstin ELSE NULL END,
    'pan', v_biz.pan,
    'state_code', v_biz.state_code,
    'bank_name', v_biz.bank_name,
    'bank_account_name', v_biz.bank_account_name,
    'bank_account_number', v_biz.bank_account_number,
    'bank_ifsc', v_biz.bank_ifsc,
    'upi_id', v_biz.upi_id,
    'is_gst_registered', v_biz.is_gst_registered,
    'gst_enabled', v_biz.gst_enabled
  );

  IF v_theme.id IS NOT NULL THEN
    v_theme_snapshot := jsonb_build_object(
      'id', v_theme.id,
      'name', v_theme.name,
      'template_key', v_theme.template_key,
      'primary_color', v_theme.primary_color,
      'accent_color', v_theme.accent_color,
      'text_color', v_theme.text_color,
      'muted_color', v_theme.muted_color,
      'surface_color', v_theme.surface_color,
      'font_family', v_theme.font_family,
      'logo_url', v_theme.logo_url,
      'logo_position', v_theme.logo_position,
      'signature_url', v_theme.signature_url,
      'signature_position', v_theme.signature_position,
      'signature_label', v_theme.signature_label,
      'background_image_url', v_theme.background_image_url,
      'background_opacity', v_theme.background_opacity,
      'watermark_logo_url', v_theme.watermark_logo_url,
      'watermark_opacity', v_theme.watermark_opacity,
      'watermark_size', v_theme.watermark_size,
      'watermark_position', v_theme.watermark_position,
      'header_text', v_theme.header_text,
      'footer_text', v_theme.footer_text,
      'terms_and_conditions', COALESCE(v_invoice.terms_and_conditions, v_theme.terms_and_conditions),
      'show_bank_details', v_theme.show_bank_details,
      'show_upi_details', v_theme.show_upi_details,
      'show_sku_column', v_theme.show_sku_column
    );
  ELSE
    v_theme_snapshot := jsonb_build_object(
      'name', 'Classic Corporate',
      'template_key', 'classic_corporate',
      'primary_color', '#0F172A',
      'accent_color', '#DC2626',
      'text_color', '#111827',
      'muted_color', '#64748B',
      'surface_color', '#F8FAFC',
      'font_family', 'manrope',
      'logo_position', 'left',
      'signature_position', 'right',
      'signature_label', 'Authorised Signatory',
      'header_text', 'COMMERCIAL SALE INVOICE',
      'footer_text', v_biz.default_footer,
      'terms_and_conditions', COALESCE(v_invoice.terms_and_conditions, v_biz.default_terms),
      'show_bank_details', true,
      'show_upi_details', true,
      'show_sku_column', true
    );
  END IF;

  UPDATE public.invoices
  SET
    status             = 'issued',
    invoice_number     = v_invoice_number,
    financial_year     = v_fy,
    issue_request_id   = p_issue_request_id,
    issued_at          = now(),
    issued_by          = v_user_id,
    stock_deducted     = true,
    outstanding_amount = GREATEST(0, total_amount - amount_received),
    payment_status     = CASE
      WHEN total_amount = 0 OR amount_received >= total_amount THEN 'paid'
      WHEN amount_received > 0 THEN 'partial'
      ELSE 'unpaid'
    END,
    business_snapshot  = v_biz_snapshot,
    theme_snapshot     = v_theme_snapshot
  WHERE id = v_invoice.id
  RETURNING * INTO v_result;

  INSERT INTO public.invoice_audit_logs (invoice_id, action, actor_id, details)
  VALUES (
    v_invoice.id,
    'issued',
    v_user_id,
    jsonb_build_object(
      'invoice_number', v_invoice_number,
      'financial_year', v_fy,
      'business_code', v_biz.code,
      'total_amount', v_result.total_amount
    )
  );

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.issue_invoice(uuid, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.issue_invoice(uuid, uuid) TO authenticated, postgres;
