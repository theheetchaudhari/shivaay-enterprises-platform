-- =============================================================================
-- Migration: invoice_management_v1
-- Branch:    feature/standalone-invoice-management
-- Purpose:
--   Standalone Invoice Management V1 integrated with Shivaay Enterprise Admin:
--     1. business_profiles (Shivaay Enterprise [unregistered] & Siddhi Insulation [GST disabled until accountant confirmation])
--     2. invoice_themes (3 ready-made templates per business + custom design studio)
--     3. invoice_customers (optional saved B2B contacts for autofill, separate from auth-linked customers)
--     4. invoice_sequences (concurrency-safe per-business, per-Indian-FY invoice numbering)
--     5. invoices, invoice_items, invoice_payments, invoice_audit_logs
--     6. Atomic inventory integration reusing products, inventory_balances, inventory_movements, and record_inventory_movement
--     7. Admin-only RLS + SECURITY DEFINER RPCs + immutability triggers
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 0. Storage bucket & policies for invoice design assets (logos, signatures, watermarks, backgrounds)
-- ---------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'invoice-assets',
  'invoice-assets',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Admins can view invoice assets" ON storage.objects;
DROP POLICY IF EXISTS "Anyone can view invoice assets" ON storage.objects;
CREATE POLICY "Anyone can view invoice assets"
  ON storage.objects
  FOR SELECT
  TO PUBLIC
  USING (bucket_id = 'invoice-assets');

DROP POLICY IF EXISTS "Admins can upload invoice assets" ON storage.objects;
CREATE POLICY "Admins can upload invoice assets"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'invoice-assets'
    AND EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = (SELECT auth.uid() AS uid)
        AND profiles.role = 'admin'::text
    )
  );

DROP POLICY IF EXISTS "Admins can update invoice assets" ON storage.objects;
CREATE POLICY "Admins can update invoice assets"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'invoice-assets'
    AND EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = (SELECT auth.uid() AS uid)
        AND profiles.role = 'admin'::text
    )
  )
  WITH CHECK (
    bucket_id = 'invoice-assets'
    AND EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = (SELECT auth.uid() AS uid)
        AND profiles.role = 'admin'::text
    )
  );

DROP POLICY IF EXISTS "Admins can delete invoice assets" ON storage.objects;
CREATE POLICY "Admins can delete invoice assets"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'invoice-assets'
    AND EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = (SELECT auth.uid() AS uid)
        AND profiles.role = 'admin'::text
    )
  );

-- ---------------------------------------------------------------------------
-- 1. Extend inventory_movements & record_inventory_movement for atomic invoice stock integration
-- ---------------------------------------------------------------------------

ALTER TABLE public.inventory_movements
  DROP CONSTRAINT IF EXISTS inventory_movements_movement_type_check;

ALTER TABLE public.inventory_movements
  ADD CONSTRAINT inventory_movements_movement_type_check
  CHECK (movement_type IN ('stock_in', 'adjustment', 'invoice_sale', 'invoice_cancellation'));

ALTER TABLE public.inventory_movements
  DROP CONSTRAINT IF EXISTS inventory_movements_invoice_sale_negative_check;

ALTER TABLE public.inventory_movements
  ADD CONSTRAINT inventory_movements_invoice_sale_negative_check
  CHECK (movement_type <> 'invoice_sale' OR quantity_delta < 0);

ALTER TABLE public.inventory_movements
  DROP CONSTRAINT IF EXISTS inventory_movements_invoice_cancellation_positive_check;

ALTER TABLE public.inventory_movements
  ADD CONSTRAINT inventory_movements_invoice_cancellation_positive_check
  CHECK (movement_type <> 'invoice_cancellation' OR quantity_delta > 0);

-- Keep the exact 5-argument signature so existing inventoryService.js calls stay compatible
-- while enabling atomic invoice sale & cancellation movements inside trusted invoice RPCs.
CREATE OR REPLACE FUNCTION public.record_inventory_movement(
  p_product_id        uuid,
  p_movement_type     text,
  p_quantity_delta    integer,
  p_reason            text DEFAULT NULL,
  p_client_request_id uuid DEFAULT NULL
)
  RETURNS public.inventory_movements
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  v_user_id          uuid;
  v_product          record;
  v_balance          record;
  v_quantity_after   integer;
  v_clean_reason     text;
  v_existing         public.inventory_movements;
  v_movement         public.inventory_movements;
  v_in_invoice_rpc   boolean;
BEGIN
  -- 1. Authenticate & authorize admin
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = v_user_id
      AND role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  v_in_invoice_rpc := (current_setting('app.invoice_rpc_active', true) = 'true');

  -- 2. Validate inputs
  IF p_client_request_id IS NULL THEN
    RAISE EXCEPTION 'client_request_id is required' USING ERRCODE = '22023';
  END IF;

  IF p_product_id IS NULL THEN
    RAISE EXCEPTION 'product_id is required' USING ERRCODE = '22023';
  END IF;

  IF p_movement_type IS NULL OR p_movement_type NOT IN ('stock_in', 'adjustment', 'invoice_sale', 'invoice_cancellation') THEN
    RAISE EXCEPTION 'Invalid movement_type: %', p_movement_type USING ERRCODE = '22023';
  END IF;

  IF p_movement_type IN ('invoice_sale', 'invoice_cancellation') AND NOT v_in_invoice_rpc THEN
    RAISE EXCEPTION 'Invoice stock movements must be recorded through invoice workflows'
      USING ERRCODE = '42501';
  END IF;

  IF p_quantity_delta IS NULL OR p_quantity_delta = 0 THEN
    RAISE EXCEPTION 'quantity_delta must be a non-zero integer' USING ERRCODE = '22023';
  END IF;

  IF p_movement_type = 'stock_in' AND p_quantity_delta <= 0 THEN
    RAISE EXCEPTION 'stock_in quantity_delta must be positive' USING ERRCODE = '22023';
  END IF;

  IF p_movement_type = 'invoice_sale' AND p_quantity_delta >= 0 THEN
    RAISE EXCEPTION 'invoice_sale quantity_delta must be negative' USING ERRCODE = '22023';
  END IF;

  IF p_movement_type = 'invoice_cancellation' AND p_quantity_delta <= 0 THEN
    RAISE EXCEPTION 'invoice_cancellation quantity_delta must be positive' USING ERRCODE = '22023';
  END IF;

  v_clean_reason := NULLIF(btrim(p_reason), '');
  IF v_clean_reason IS NULL THEN
    RAISE EXCEPTION 'A non-empty reason is required for all stock movements' USING ERRCODE = '22023';
  END IF;

  -- 3. Serialize concurrent requests sharing the same client_request_id
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_client_request_id::text, 0)
  );

  -- 4. Idempotency check
  SELECT *
  INTO v_existing
  FROM public.inventory_movements
  WHERE client_request_id = p_client_request_id;

  IF FOUND THEN
    IF v_existing.product_id IS DISTINCT FROM p_product_id
       OR v_existing.movement_type IS DISTINCT FROM p_movement_type
       OR v_existing.quantity_delta IS DISTINCT FROM p_quantity_delta
       OR v_existing.reason IS DISTINCT FROM v_clean_reason THEN
      RAISE EXCEPTION 'Idempotency conflict: client_request_id % was already used for a different inventory movement',
        p_client_request_id
        USING ERRCODE = '23505';
    END IF;

    RETURN v_existing;
  END IF;

  -- 5. Verify product exists; block archived products except for invoice cancellation restoration
  SELECT id, name, archived_at
  INTO v_product
  FROM public.products
  WHERE id = p_product_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found: %', p_product_id USING ERRCODE = 'P0002';
  END IF;

  IF v_product.archived_at IS NOT NULL
     AND NOT (p_movement_type = 'invoice_cancellation' AND v_in_invoice_rpc) THEN
    RAISE EXCEPTION 'Cannot record stock movement for archived product: %', v_product.name
      USING ERRCODE = '22023';
  END IF;

  -- 6. Ensure balance row exists and lock it FOR UPDATE
  INSERT INTO public.inventory_balances (product_id, quantity)
  VALUES (p_product_id, 0)
  ON CONFLICT (product_id) DO NOTHING;

  SELECT id, quantity
  INTO v_balance
  FROM public.inventory_balances
  WHERE product_id = p_product_id
  FOR UPDATE;

  -- 7. Compute and validate new balance (prevent negative stock)
  v_quantity_after := v_balance.quantity + p_quantity_delta;
  IF v_quantity_after < 0 THEN
    RAISE EXCEPTION 'Insufficient stock for %: current balance is %, requested delta is %',
      v_product.name, v_balance.quantity, p_quantity_delta
      USING ERRCODE = '22003';
  END IF;

  -- 8. Update balance and append immutable movement record atomically
  UPDATE public.inventory_balances
  SET quantity = v_quantity_after
  WHERE id = v_balance.id;

  INSERT INTO public.inventory_movements (
    product_id,
    product_name_snapshot,
    movement_type,
    quantity_delta,
    quantity_before,
    quantity_after,
    reason,
    created_by,
    client_request_id
  )
  VALUES (
    p_product_id,
    v_product.name,
    p_movement_type,
    p_quantity_delta,
    v_balance.quantity,
    v_quantity_after,
    v_clean_reason,
    v_user_id,
    p_client_request_id
  )
  RETURNING * INTO v_movement;

  RETURN v_movement;
END;
$$;

REVOKE ALL ON FUNCTION public.record_inventory_movement(uuid, text, integer, text, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.record_inventory_movement(uuid, text, integer, text, uuid) TO authenticated, postgres;

-- ---------------------------------------------------------------------------
-- 2. Business Profiles
-- ---------------------------------------------------------------------------

CREATE TABLE public.business_profiles (
  id                              uuid                     NOT NULL DEFAULT gen_random_uuid(),
  code                            text                     NOT NULL,
  name                            text                     NOT NULL,
  legal_name                      text                     NOT NULL,
  tagline                         text,
  address_line1                   text,
  address_line2                   text,
  city                            text,
  state                           text,
  pincode                         text,
  phone                           text,
  email                           text,
  website                         text,
  gstin                           text,
  pan                             text,
  state_code                      text,
  bank_name                       text,
  bank_account_name               text,
  bank_account_number             text,
  bank_ifsc                       text,
  upi_id                          text,
  invoice_prefix                  text                     NOT NULL,
  is_gst_registered               boolean                  NOT NULL DEFAULT false,
  gst_enabled                     boolean                  NOT NULL DEFAULT false,
  gst_confirmed_with_accountant   boolean                  NOT NULL DEFAULT false,
  gst_status_note                 text,
  default_terms                   text,
  default_footer                  text,
  is_active                       boolean                  NOT NULL DEFAULT true,
  created_at                      timestamp with time zone NOT NULL DEFAULT now(),
  updated_at                      timestamp with time zone NOT NULL DEFAULT now(),

  CONSTRAINT business_profiles_pkey PRIMARY KEY (id),
  CONSTRAINT business_profiles_code_key UNIQUE (code),
  CONSTRAINT business_profiles_code_check CHECK (code IN ('shivaay_enterprise', 'siddhi_insulation')),
  CONSTRAINT business_profiles_name_not_blank CHECK (btrim(name) <> '' AND btrim(legal_name) <> ''),
  CONSTRAINT business_profiles_prefix_not_blank CHECK (btrim(invoice_prefix) <> ''),
  -- Shivaay Enterprise is strictly unregistered commercial receipts; GST can never be enabled on it.
  CONSTRAINT business_profiles_shivaay_never_gst_check
    CHECK (code <> 'shivaay_enterprise' OR (is_gst_registered = false AND gst_enabled = false AND gstin IS NULL)),
  -- GST issuance cannot be turned on unless explicitly confirmed with accountant.
  CONSTRAINT business_profiles_gst_confirmation_check
    CHECK (gst_confirmed_with_accountant = true OR gst_enabled = false)
);

ALTER TABLE public.business_profiles ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS trg_business_profiles_updated_at ON public.business_profiles;
CREATE TRIGGER trg_business_profiles_updated_at
  BEFORE UPDATE ON public.business_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE POLICY "Admins can view business profiles"
  ON public.business_profiles
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = (SELECT auth.uid() AS uid)
        AND profiles.role = 'admin'::text
    )
  );

REVOKE ALL ON TABLE public.business_profiles FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.business_profiles TO authenticated;
GRANT ALL ON TABLE public.business_profiles TO postgres;

-- Seed the two business profiles idempotently
INSERT INTO public.business_profiles (
  code,
  name,
  legal_name,
  tagline,
  address_line1,
  city,
  state,
  pincode,
  website,
  gstin,
  state_code,
  invoice_prefix,
  is_gst_registered,
  gst_enabled,
  gst_confirmed_with_accountant,
  gst_status_note,
  default_terms,
  default_footer
)
VALUES
  (
    'shivaay_enterprise',
    'Shivaay Enterprise',
    'Shivaay Enterprise',
    'Wholesale Beverages, FMCG & General Store Supplies',
    'GIDC Estate, Ankleshwar',
    'Ankleshwar',
    'Gujarat',
    '393002',
    'https://shivaayenterprise.com',
    NULL,
    '24',
    'SHV',
    false,
    false,
    false,
    'Unregistered commercial entity. Issues normal commercial sale receipts without GST.',
    E'1. Goods once sold will not be taken back unless damaged in transit.\n2. Please verify quantities and condition at the time of delivery.\n3. All disputes subject to Ankleshwar, Gujarat jurisdiction.',
    'Thank you for your business with Shivaay Enterprise.'
  ),
  (
    'siddhi_insulation',
    'Siddhi Insulation',
    'Siddhi Insulation',
    'Industrial & Commercial Supplies',
    'Ankleshwar, Bharuch',
    'Ankleshwar',
    'Gujarat',
    '393002',
    NULL,
    NULL,
    '24',
    'SID',
    true,
    false,
    false,
    'GST profile configured. Tax invoice issuance is disabled until owner confirms supplier & tax arrangement with accountant.',
    E'1. Subject to Ankleshwar, Gujarat jurisdiction.\n2. Please quote invoice number on all payment references.',
    'Thank you for your business with Siddhi Insulation.'
  )
ON CONFLICT (code) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Invoice Themes (Design Studio — saved per business, 3 presets + custom)
-- ---------------------------------------------------------------------------

CREATE TABLE public.invoice_themes (
  id                     uuid                     NOT NULL DEFAULT gen_random_uuid(),
  business_profile_id    uuid                     NOT NULL,
  name                   text                     NOT NULL,
  template_key           text                     NOT NULL,
  is_default             boolean                  NOT NULL DEFAULT false,
  primary_color          text                     NOT NULL DEFAULT '#0F172A',
  accent_color           text                     NOT NULL DEFAULT '#DC2626',
  text_color             text                     NOT NULL DEFAULT '#111827',
  muted_color            text                     NOT NULL DEFAULT '#64748B',
  surface_color          text                     NOT NULL DEFAULT '#F8FAFC',
  logo_url               text,
  signature_url          text,
  signature_label        text                     NOT NULL DEFAULT 'Authorised Signatory',
  background_image_url   text,
  background_opacity     numeric(3,2)             NOT NULL DEFAULT 0.08,
  watermark_logo_url     text,
  watermark_opacity      numeric(3,2)             NOT NULL DEFAULT 0.06,
  watermark_size         integer                  NOT NULL DEFAULT 260,
  watermark_position     text                     NOT NULL DEFAULT 'center',
  header_text            text,
  footer_text            text,
  terms_and_conditions   text,
  show_bank_details      boolean                  NOT NULL DEFAULT true,
  show_upi_details       boolean                  NOT NULL DEFAULT true,
  show_sku_column        boolean                  NOT NULL DEFAULT true,
  created_at             timestamp with time zone NOT NULL DEFAULT now(),
  updated_at             timestamp with time zone NOT NULL DEFAULT now(),

  CONSTRAINT invoice_themes_pkey PRIMARY KEY (id),
  CONSTRAINT invoice_themes_business_profile_id_fkey
    FOREIGN KEY (business_profile_id) REFERENCES public.business_profiles(id) ON DELETE CASCADE,
  CONSTRAINT invoice_themes_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT invoice_themes_template_key_check
    CHECK (template_key IN ('classic_corporate', 'modern_minimal', 'bold_ledger', 'custom')),
  CONSTRAINT invoice_themes_background_opacity_check
    CHECK (background_opacity >= 0 AND background_opacity <= 1),
  CONSTRAINT invoice_themes_watermark_opacity_check
    CHECK (watermark_opacity >= 0 AND watermark_opacity <= 1),
  CONSTRAINT invoice_themes_watermark_size_check
    CHECK (watermark_size >= 60 AND watermark_size <= 600),
  CONSTRAINT invoice_themes_watermark_position_check
    CHECK (watermark_position IN ('center', 'top_right', 'bottom_right', 'top_left', 'bottom_left', 'diagonal'))
);

ALTER TABLE public.invoice_themes ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX idx_invoice_themes_default_per_business
  ON public.invoice_themes (business_profile_id)
  WHERE is_default = true;

CREATE INDEX idx_invoice_themes_business_id
  ON public.invoice_themes (business_profile_id, created_at ASC);

DROP TRIGGER IF EXISTS trg_invoice_themes_updated_at ON public.invoice_themes;
CREATE TRIGGER trg_invoice_themes_updated_at
  BEFORE UPDATE ON public.invoice_themes
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE POLICY "Admins can view invoice themes"
  ON public.invoice_themes FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = (SELECT auth.uid() AS uid) AND profiles.role = 'admin'::text));

CREATE POLICY "Admins can insert invoice themes"
  ON public.invoice_themes FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = (SELECT auth.uid() AS uid) AND profiles.role = 'admin'::text));

CREATE POLICY "Admins can update invoice themes"
  ON public.invoice_themes FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = (SELECT auth.uid() AS uid) AND profiles.role = 'admin'::text))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = (SELECT auth.uid() AS uid) AND profiles.role = 'admin'::text));

CREATE POLICY "Admins can delete invoice themes"
  ON public.invoice_themes FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = (SELECT auth.uid() AS uid) AND profiles.role = 'admin'::text));

REVOKE ALL ON TABLE public.invoice_themes FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.invoice_themes TO authenticated;
GRANT ALL ON TABLE public.invoice_themes TO postgres;

-- Seed 3 ready-made templates per business profile if none exist yet
INSERT INTO public.invoice_themes (
  business_profile_id,
  name,
  template_key,
  is_default,
  primary_color,
  accent_color,
  text_color,
  muted_color,
  surface_color,
  logo_url,
  watermark_logo_url,
  watermark_opacity,
  watermark_size,
  watermark_position,
  header_text,
  footer_text,
  terms_and_conditions
)
SELECT
  bp.id,
  tpl.name,
  tpl.template_key,
  tpl.is_default,
  tpl.primary_color,
  tpl.accent_color,
  '#111827',
  '#64748B',
  tpl.surface_color,
  CASE WHEN bp.code = 'shivaay_enterprise' THEN '/logo.png' ELSE NULL END,
  CASE WHEN bp.code = 'shivaay_enterprise' THEN '/logo.png' ELSE NULL END,
  0.06,
  260,
  'center',
  tpl.header_text,
  bp.default_footer,
  bp.default_terms
FROM public.business_profiles bp
CROSS JOIN (
  VALUES
    ('Classic Corporate', 'classic_corporate', true,  '#0F172A', '#DC2626', '#F8FAFC', 'COMMERCIAL SALE INVOICE'),
    ('Modern Minimal',    'modern_minimal',    false, '#1E293B', '#2563EB', '#F8FAFC', 'BILL OF SALE'),
    ('Bold Ledger',       'bold_ledger',       false, '#111827', '#B91C1C', '#F1F5F9', 'WHOLESALE SUPPLY MEMO')
) AS tpl(name, template_key, is_default, primary_color, accent_color, surface_color, header_text)
WHERE NOT EXISTS (
  SELECT 1 FROM public.invoice_themes it
  WHERE it.business_profile_id = bp.id AND it.template_key = tpl.template_key
);

-- ---------------------------------------------------------------------------
-- 4. Invoice Customers (Saved manual/B2B billing contacts for autofill)
-- ---------------------------------------------------------------------------

CREATE TABLE public.invoice_customers (
  id                 uuid                     NOT NULL DEFAULT gen_random_uuid(),
  name               text                     NOT NULL,
  phone              text,
  email              text,
  company_name       text,
  gstin              text,
  billing_address    text,
  linked_customer_id uuid,
  notes              text,
  created_by         uuid,
  created_at         timestamp with time zone NOT NULL DEFAULT now(),
  updated_at         timestamp with time zone NOT NULL DEFAULT now(),

  CONSTRAINT invoice_customers_pkey PRIMARY KEY (id),
  CONSTRAINT invoice_customers_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT invoice_customers_linked_customer_fkey
    FOREIGN KEY (linked_customer_id) REFERENCES public.customers(id) ON DELETE SET NULL,
  CONSTRAINT invoice_customers_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL
);

ALTER TABLE public.invoice_customers ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_invoice_customers_name ON public.invoice_customers (lower(name));
CREATE INDEX idx_invoice_customers_phone ON public.invoice_customers (phone) WHERE phone IS NOT NULL;
CREATE UNIQUE INDEX idx_invoice_customers_identity_unique
  ON public.invoice_customers (
    lower(btrim(name)),
    COALESCE(NULLIF(regexp_replace(COALESCE(phone, ''), '\D', '', 'g'), ''), '')
  );

DROP TRIGGER IF EXISTS trg_invoice_customers_updated_at ON public.invoice_customers;
CREATE TRIGGER trg_invoice_customers_updated_at
  BEFORE UPDATE ON public.invoice_customers
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE POLICY "Admins can view invoice customers"
  ON public.invoice_customers FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = (SELECT auth.uid() AS uid) AND profiles.role = 'admin'::text));

CREATE POLICY "Admins can insert invoice customers"
  ON public.invoice_customers FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = (SELECT auth.uid() AS uid) AND profiles.role = 'admin'::text));

CREATE POLICY "Admins can update invoice customers"
  ON public.invoice_customers FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = (SELECT auth.uid() AS uid) AND profiles.role = 'admin'::text))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = (SELECT auth.uid() AS uid) AND profiles.role = 'admin'::text));

CREATE POLICY "Admins can delete invoice customers"
  ON public.invoice_customers FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = (SELECT auth.uid() AS uid) AND profiles.role = 'admin'::text));

REVOKE ALL ON TABLE public.invoice_customers FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.invoice_customers TO authenticated;
GRANT ALL ON TABLE public.invoice_customers TO postgres;

-- ---------------------------------------------------------------------------
-- 5. Invoice Sequences (Per-business, per-Indian-FY concurrency-safe numbering)
-- ---------------------------------------------------------------------------

CREATE TABLE public.invoice_sequences (
  id                  uuid                     NOT NULL DEFAULT gen_random_uuid(),
  business_profile_id uuid                     NOT NULL,
  financial_year      text                     NOT NULL,
  last_number         integer                  NOT NULL DEFAULT 0,
  updated_at          timestamp with time zone NOT NULL DEFAULT now(),

  CONSTRAINT invoice_sequences_pkey PRIMARY KEY (id),
  CONSTRAINT invoice_sequences_business_fy_key UNIQUE (business_profile_id, financial_year),
  CONSTRAINT invoice_sequences_business_fkey
    FOREIGN KEY (business_profile_id) REFERENCES public.business_profiles(id) ON DELETE RESTRICT,
  CONSTRAINT invoice_sequences_last_number_non_negative CHECK (last_number >= 0),
  CONSTRAINT invoice_sequences_fy_format_check CHECK (financial_year ~ '^[0-9]{2}-[0-9]{2}$')
);

ALTER TABLE public.invoice_sequences ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS trg_invoice_sequences_updated_at ON public.invoice_sequences;
CREATE TRIGGER trg_invoice_sequences_updated_at
  BEFORE UPDATE ON public.invoice_sequences
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE POLICY "Admins can view invoice sequences"
  ON public.invoice_sequences FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = (SELECT auth.uid() AS uid) AND profiles.role = 'admin'::text));

REVOKE ALL ON TABLE public.invoice_sequences FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.invoice_sequences TO authenticated;
GRANT ALL ON TABLE public.invoice_sequences TO postgres;

CREATE OR REPLACE FUNCTION public.get_indian_financial_year(p_date date)
  RETURNS text
  LANGUAGE plpgsql
  IMMUTABLE
  SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  v_year       integer;
  v_start_year integer;
BEGIN
  IF p_date IS NULL THEN
    RAISE EXCEPTION 'p_date is required' USING ERRCODE = '22023';
  END IF;

  v_year := EXTRACT(YEAR FROM p_date)::integer;
  IF EXTRACT(MONTH FROM p_date)::integer >= 4 THEN
    v_start_year := v_year;
  ELSE
    v_start_year := v_year - 1;
  END IF;

  RETURN lpad((v_start_year % 100)::text, 2, '0') || '-' || lpad(((v_start_year + 1) % 100)::text, 2, '0');
END;
$$;

REVOKE ALL ON FUNCTION public.get_indian_financial_year(date) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_indian_financial_year(date) TO authenticated, postgres;

-- ---------------------------------------------------------------------------
-- 6. Invoices, Invoice Items, Invoice Payments, Invoice Audit Logs
-- ---------------------------------------------------------------------------

CREATE TABLE public.invoices (
  id                      uuid                     NOT NULL DEFAULT gen_random_uuid(),
  business_profile_id     uuid                     NOT NULL,
  theme_id                uuid,
  invoice_customer_id     uuid,
  invoice_number          text,
  financial_year          text,
  status                  text                     NOT NULL DEFAULT 'draft',
  payment_status          text                     NOT NULL DEFAULT 'unpaid',
  invoice_date            date                     NOT NULL DEFAULT CURRENT_DATE,
  due_date                date,
  is_walk_in              boolean                  NOT NULL DEFAULT false,
  customer_name           text                     NOT NULL,
  customer_phone          text,
  customer_email          text,
  customer_address        text,
  customer_gstin          text,
  gross_amount            numeric(12,2)            NOT NULL DEFAULT 0,
  item_discount_total     numeric(12,2)            NOT NULL DEFAULT 0,
  subtotal                numeric(12,2)            NOT NULL DEFAULT 0,
  overall_discount_type   text                     NOT NULL DEFAULT 'none',
  overall_discount_value  numeric(12,2)            NOT NULL DEFAULT 0,
  overall_discount_amount numeric(12,2)            NOT NULL DEFAULT 0,
  tax_amount              numeric(12,2)            NOT NULL DEFAULT 0,
  total_amount            numeric(12,2)            NOT NULL DEFAULT 0,
  amount_received         numeric(12,2)            NOT NULL DEFAULT 0,
  outstanding_amount      numeric(12,2)            NOT NULL DEFAULT 0,
  notes                   text,
  terms_and_conditions    text,
  business_snapshot       jsonb,
  theme_snapshot          jsonb,
  issue_request_id        uuid,
  cancel_request_id       uuid,
  issued_at               timestamp with time zone,
  issued_by               uuid,
  cancelled_at            timestamp with time zone,
  cancelled_by            uuid,
  cancellation_reason     text,
  stock_deducted          boolean                  NOT NULL DEFAULT false,
  stock_restored          boolean                  NOT NULL DEFAULT false,
  created_by              uuid,
  created_at              timestamp with time zone NOT NULL DEFAULT now(),
  updated_at              timestamp with time zone NOT NULL DEFAULT now(),

  CONSTRAINT invoices_pkey PRIMARY KEY (id),
  CONSTRAINT invoices_business_profile_fkey
    FOREIGN KEY (business_profile_id) REFERENCES public.business_profiles(id) ON DELETE RESTRICT,
  CONSTRAINT invoices_theme_fkey
    FOREIGN KEY (theme_id) REFERENCES public.invoice_themes(id) ON DELETE SET NULL,
  CONSTRAINT invoices_customer_fkey
    FOREIGN KEY (invoice_customer_id) REFERENCES public.invoice_customers(id) ON DELETE SET NULL,
  CONSTRAINT invoices_issued_by_fkey
    FOREIGN KEY (issued_by) REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT invoices_cancelled_by_fkey
    FOREIGN KEY (cancelled_by) REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT invoices_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT invoices_status_check CHECK (status IN ('draft', 'issued', 'cancelled')),
  CONSTRAINT invoices_payment_status_check CHECK (payment_status IN ('unpaid', 'partial', 'paid')),
  CONSTRAINT invoices_customer_name_not_blank CHECK (btrim(customer_name) <> ''),
  CONSTRAINT invoices_overall_discount_type_check CHECK (overall_discount_type IN ('none', 'fixed', 'percent')),
  CONSTRAINT invoices_overall_discount_value_check
    CHECK (overall_discount_value >= 0 AND (overall_discount_type <> 'percent' OR overall_discount_value <= 100)),
  CONSTRAINT invoices_amounts_non_negative_check CHECK (
    gross_amount >= 0
    AND item_discount_total >= 0
    AND subtotal >= 0
    AND overall_discount_amount >= 0
    AND tax_amount >= 0
    AND total_amount >= 0
    AND amount_received >= 0
    AND outstanding_amount >= 0
  ),
  CONSTRAINT invoices_payment_bounds_check CHECK (amount_received <= total_amount),
  CONSTRAINT invoices_issued_number_check CHECK (status = 'draft' OR invoice_number IS NOT NULL),
  CONSTRAINT invoices_cancelled_reason_check
    CHECK (status <> 'cancelled' OR (cancelled_at IS NOT NULL AND btrim(COALESCE(cancellation_reason, '')) <> '')),
  CONSTRAINT invoices_issue_request_id_key UNIQUE (issue_request_id),
  CONSTRAINT invoices_cancel_request_id_key UNIQUE (cancel_request_id)
);

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX idx_invoices_number_unique
  ON public.invoices (invoice_number)
  WHERE invoice_number IS NOT NULL;

CREATE INDEX idx_invoices_status_date
  ON public.invoices (status, invoice_date DESC, created_at DESC);

CREATE INDEX idx_invoices_payment_status
  ON public.invoices (payment_status, invoice_date DESC);

CREATE INDEX idx_invoices_business_date
  ON public.invoices (business_profile_id, invoice_date DESC);

CREATE INDEX idx_invoices_customer_name
  ON public.invoices (lower(customer_name));

CREATE INDEX idx_invoices_customer_phone
  ON public.invoices (customer_phone)
  WHERE customer_phone IS NOT NULL;

DROP TRIGGER IF EXISTS trg_invoices_updated_at ON public.invoices;
CREATE TRIGGER trg_invoices_updated_at
  BEFORE UPDATE ON public.invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE POLICY "Admins can view invoices"
  ON public.invoices FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = (SELECT auth.uid() AS uid) AND profiles.role = 'admin'::text));

REVOKE ALL ON TABLE public.invoices FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.invoices TO authenticated;
GRANT ALL ON TABLE public.invoices TO postgres;

-- Invoice line items
CREATE TABLE public.invoice_items (
  id                    uuid                     NOT NULL DEFAULT gen_random_uuid(),
  invoice_id            uuid                     NOT NULL,
  sort_order            integer                  NOT NULL DEFAULT 0,
  product_id            uuid                     NOT NULL,
  product_name_snapshot text                     NOT NULL,
  sku_snapshot          text,
  stock_unit_snapshot   text                     NOT NULL DEFAULT 'pcs',
  master_unit_price     numeric(12,2),
  unit_price            numeric(12,2)            NOT NULL,
  quantity              integer                  NOT NULL,
  discount_type         text                     NOT NULL DEFAULT 'none',
  discount_value        numeric(12,2)            NOT NULL DEFAULT 0,
  discount_amount       numeric(12,2)            NOT NULL DEFAULT 0,
  line_gross            numeric(12,2)            NOT NULL DEFAULT 0,
  line_total            numeric(12,2)            NOT NULL DEFAULT 0,
  issue_movement_id     uuid,
  restore_movement_id   uuid,
  created_at            timestamp with time zone NOT NULL DEFAULT now(),

  CONSTRAINT invoice_items_pkey PRIMARY KEY (id),
  CONSTRAINT invoice_items_invoice_fkey
    FOREIGN KEY (invoice_id) REFERENCES public.invoices(id) ON DELETE CASCADE,
  CONSTRAINT invoice_items_product_fkey
    FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE RESTRICT,
  CONSTRAINT invoice_items_issue_movement_fkey
    FOREIGN KEY (issue_movement_id) REFERENCES public.inventory_movements(id) ON DELETE RESTRICT,
  CONSTRAINT invoice_items_restore_movement_fkey
    FOREIGN KEY (restore_movement_id) REFERENCES public.inventory_movements(id) ON DELETE RESTRICT,
  CONSTRAINT invoice_items_product_name_not_blank CHECK (btrim(product_name_snapshot) <> ''),
  CONSTRAINT invoice_items_quantity_positive CHECK (quantity > 0),
  CONSTRAINT invoice_items_unit_price_non_negative CHECK (unit_price >= 0),
  CONSTRAINT invoice_items_discount_type_check CHECK (discount_type IN ('none', 'fixed', 'percent')),
  CONSTRAINT invoice_items_discount_value_check
    CHECK (discount_value >= 0 AND (discount_type <> 'percent' OR discount_value <= 100)),
  CONSTRAINT invoice_items_amounts_non_negative
    CHECK (discount_amount >= 0 AND line_gross >= 0 AND line_total >= 0)
);

ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_invoice_items_invoice_sort
  ON public.invoice_items (invoice_id, sort_order ASC, id ASC);

CREATE INDEX idx_invoice_items_product_id
  ON public.invoice_items (product_id);

CREATE POLICY "Admins can view invoice items"
  ON public.invoice_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = (SELECT auth.uid() AS uid) AND profiles.role = 'admin'::text));

REVOKE ALL ON TABLE public.invoice_items FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.invoice_items TO authenticated;
GRANT ALL ON TABLE public.invoice_items TO postgres;

-- Invoice payments
CREATE TABLE public.invoice_payments (
  id                uuid                     NOT NULL DEFAULT gen_random_uuid(),
  invoice_id        uuid                     NOT NULL,
  amount            numeric(12,2)            NOT NULL,
  payment_date      date                     NOT NULL DEFAULT CURRENT_DATE,
  payment_method    text                     NOT NULL,
  reference_number  text,
  notes             text,
  client_request_id uuid,
  created_by        uuid                     NOT NULL,
  created_at        timestamp with time zone NOT NULL DEFAULT now(),

  CONSTRAINT invoice_payments_pkey PRIMARY KEY (id),
  CONSTRAINT invoice_payments_invoice_fkey
    FOREIGN KEY (invoice_id) REFERENCES public.invoices(id) ON DELETE RESTRICT,
  CONSTRAINT invoice_payments_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE RESTRICT,
  CONSTRAINT invoice_payments_amount_positive CHECK (amount > 0),
  CONSTRAINT invoice_payments_method_check
    CHECK (payment_method IN ('Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other')),
  CONSTRAINT invoice_payments_client_request_id_key UNIQUE (client_request_id)
);

ALTER TABLE public.invoice_payments ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_invoice_payments_invoice_date
  ON public.invoice_payments (invoice_id, payment_date DESC, created_at DESC);

CREATE POLICY "Admins can view invoice payments"
  ON public.invoice_payments FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = (SELECT auth.uid() AS uid) AND profiles.role = 'admin'::text));

REVOKE ALL ON TABLE public.invoice_payments FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.invoice_payments TO authenticated;
GRANT ALL ON TABLE public.invoice_payments TO postgres;

-- Invoice audit logs (append-only)
CREATE TABLE public.invoice_audit_logs (
  id         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  invoice_id uuid                     NOT NULL,
  action     text                     NOT NULL,
  actor_id   uuid,
  details    jsonb                    NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT now(),

  CONSTRAINT invoice_audit_logs_pkey PRIMARY KEY (id),
  CONSTRAINT invoice_audit_logs_invoice_fkey
    FOREIGN KEY (invoice_id) REFERENCES public.invoices(id) ON DELETE CASCADE,
  CONSTRAINT invoice_audit_logs_actor_fkey
    FOREIGN KEY (actor_id) REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT invoice_audit_logs_action_check
    CHECK (action IN ('draft_created', 'draft_updated', 'issued', 'payment_recorded', 'cancelled'))
);

ALTER TABLE public.invoice_audit_logs ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_invoice_audit_logs_invoice_created
  ON public.invoice_audit_logs (invoice_id, created_at DESC);

CREATE POLICY "Admins can view invoice audit logs"
  ON public.invoice_audit_logs FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = (SELECT auth.uid() AS uid) AND profiles.role = 'admin'::text));

REVOKE ALL ON TABLE public.invoice_audit_logs FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.invoice_audit_logs TO authenticated;
GRANT ALL ON TABLE public.invoice_audit_logs TO postgres;

-- ---------------------------------------------------------------------------
-- 7. Immutability & Append-Only Triggers
-- ---------------------------------------------------------------------------

-- Protect invoices once issued or cancelled
CREATE OR REPLACE FUNCTION public.enforce_invoice_immutability()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'Issued or cancelled invoices cannot be deleted' USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  -- Allow FK ON DELETE SET NULL on nullable reference columns (theme_id, invoice_customer_id)
  -- when no other columns on an issued/cancelled invoice are modified.
  IF OLD.status <> 'draft'
     AND current_setting('app.invoice_rpc_active', true) IS DISTINCT FROM 'true' THEN
    IF NEW.business_profile_id IS NOT DISTINCT FROM OLD.business_profile_id
       AND NEW.invoice_number IS NOT DISTINCT FROM OLD.invoice_number
       AND NEW.financial_year IS NOT DISTINCT FROM OLD.financial_year
       AND NEW.status IS NOT DISTINCT FROM OLD.status
       AND NEW.payment_status IS NOT DISTINCT FROM OLD.payment_status
       AND NEW.invoice_date IS NOT DISTINCT FROM OLD.invoice_date
       AND NEW.due_date IS NOT DISTINCT FROM OLD.due_date
       AND NEW.is_walk_in IS NOT DISTINCT FROM OLD.is_walk_in
       AND NEW.customer_name IS NOT DISTINCT FROM OLD.customer_name
       AND NEW.customer_phone IS NOT DISTINCT FROM OLD.customer_phone
       AND NEW.customer_email IS NOT DISTINCT FROM OLD.customer_email
       AND NEW.customer_address IS NOT DISTINCT FROM OLD.customer_address
       AND NEW.customer_gstin IS NOT DISTINCT FROM OLD.customer_gstin
       AND NEW.gross_amount IS NOT DISTINCT FROM OLD.gross_amount
       AND NEW.item_discount_total IS NOT DISTINCT FROM OLD.item_discount_total
       AND NEW.subtotal IS NOT DISTINCT FROM OLD.subtotal
       AND NEW.overall_discount_type IS NOT DISTINCT FROM OLD.overall_discount_type
       AND NEW.overall_discount_value IS NOT DISTINCT FROM OLD.overall_discount_value
       AND NEW.overall_discount_amount IS NOT DISTINCT FROM OLD.overall_discount_amount
       AND NEW.tax_amount IS NOT DISTINCT FROM OLD.tax_amount
       AND NEW.total_amount IS NOT DISTINCT FROM OLD.total_amount
       AND NEW.amount_received IS NOT DISTINCT FROM OLD.amount_received
       AND NEW.outstanding_amount IS NOT DISTINCT FROM OLD.outstanding_amount
       AND NEW.notes IS NOT DISTINCT FROM OLD.notes
       AND NEW.terms_and_conditions IS NOT DISTINCT FROM OLD.terms_and_conditions
       AND NEW.business_snapshot IS NOT DISTINCT FROM OLD.business_snapshot
       AND NEW.theme_snapshot IS NOT DISTINCT FROM OLD.theme_snapshot
       AND NEW.issued_at IS NOT DISTINCT FROM OLD.issued_at
       AND NEW.issued_by IS NOT DISTINCT FROM OLD.issued_by
       AND NEW.cancelled_at IS NOT DISTINCT FROM OLD.cancelled_at
       AND NEW.cancelled_by IS NOT DISTINCT FROM OLD.cancelled_by
       AND NEW.cancellation_reason IS NOT DISTINCT FROM OLD.cancellation_reason
       AND NEW.stock_deducted IS NOT DISTINCT FROM OLD.stock_deducted
       AND NEW.stock_restored IS NOT DISTINCT FROM OLD.stock_restored
       AND (NEW.theme_id IS NULL OR NEW.theme_id IS NOT DISTINCT FROM OLD.theme_id)
       AND (NEW.invoice_customer_id IS NULL OR NEW.invoice_customer_id IS NOT DISTINCT FROM OLD.invoice_customer_id) THEN
      RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Issued and cancelled invoices are immutable and can only transition via invoice RPCs'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.status = 'cancelled' THEN
    RAISE EXCEPTION 'Cancelled invoices are permanently immutable' USING ERRCODE = '42501';
  END IF;

  IF OLD.status = 'issued' THEN
    -- Core document, seller, customer, totals, snapshots, and numbering can never change once issued
    IF NEW.business_profile_id IS DISTINCT FROM OLD.business_profile_id
       OR NEW.invoice_number IS DISTINCT FROM OLD.invoice_number
       OR NEW.financial_year IS DISTINCT FROM OLD.financial_year
       OR NEW.invoice_date IS DISTINCT FROM OLD.invoice_date
       OR NEW.customer_name IS DISTINCT FROM OLD.customer_name
       OR NEW.customer_phone IS DISTINCT FROM OLD.customer_phone
       OR NEW.customer_email IS DISTINCT FROM OLD.customer_email
       OR NEW.customer_address IS DISTINCT FROM OLD.customer_address
       OR NEW.customer_gstin IS DISTINCT FROM OLD.customer_gstin
       OR NEW.gross_amount IS DISTINCT FROM OLD.gross_amount
       OR NEW.item_discount_total IS DISTINCT FROM OLD.item_discount_total
       OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
       OR NEW.overall_discount_type IS DISTINCT FROM OLD.overall_discount_type
       OR NEW.overall_discount_value IS DISTINCT FROM OLD.overall_discount_value
       OR NEW.overall_discount_amount IS DISTINCT FROM OLD.overall_discount_amount
       OR NEW.tax_amount IS DISTINCT FROM OLD.tax_amount
       OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
       OR NEW.business_snapshot IS DISTINCT FROM OLD.business_snapshot
       OR NEW.theme_snapshot IS DISTINCT FROM OLD.theme_snapshot
       OR NEW.issued_at IS DISTINCT FROM OLD.issued_at
       OR NEW.issued_by IS DISTINCT FROM OLD.issued_by
       OR NEW.stock_deducted IS DISTINCT FROM OLD.stock_deducted THEN
      RAISE EXCEPTION 'Core invoice fields and snapshots cannot be modified after issuance'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_invoice_immutability() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.enforce_invoice_immutability() TO postgres;

DROP TRIGGER IF EXISTS trg_invoices_immutability ON public.invoices;
CREATE TRIGGER trg_invoices_immutability
  BEFORE UPDATE OR DELETE ON public.invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_invoice_immutability();

-- Protect invoice_items once parent invoice is issued or cancelled
CREATE OR REPLACE FUNCTION public.enforce_invoice_items_immutability()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  v_status text;
  v_inv_id uuid;
BEGIN
  v_inv_id := COALESCE(NEW.invoice_id, OLD.invoice_id);
  SELECT status INTO v_status FROM public.invoices WHERE id = v_inv_id;

  IF v_status IS DISTINCT FROM 'draft' THEN
    -- Allow only linking issue_movement_id / restore_movement_id during trusted RPC execution
    IF TG_OP = 'UPDATE'
       AND current_setting('app.invoice_rpc_active', true) = 'true'
       AND NEW.invoice_id = OLD.invoice_id
       AND NEW.product_id = OLD.product_id
       AND NEW.unit_price = OLD.unit_price
       AND NEW.quantity = OLD.quantity
       AND NEW.line_total = OLD.line_total THEN
      RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Line items of issued or cancelled invoices are immutable'
      USING ERRCODE = '42501';
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_invoice_items_immutability() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.enforce_invoice_items_immutability() TO postgres;

DROP TRIGGER IF EXISTS trg_invoice_items_immutability ON public.invoice_items;
CREATE TRIGGER trg_invoice_items_immutability
  BEFORE INSERT OR UPDATE OR DELETE ON public.invoice_items
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_invoice_items_immutability();

-- Make invoice_payments & invoice_audit_logs append-only
CREATE OR REPLACE FUNCTION public.prevent_invoice_ledger_mutation()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
AS $$
BEGIN
  RAISE EXCEPTION '% is append-only and cannot be updated or deleted', TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_invoice_ledger_mutation() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.prevent_invoice_ledger_mutation() TO postgres;

DROP TRIGGER IF EXISTS trg_invoice_payments_immutable ON public.invoice_payments;
CREATE TRIGGER trg_invoice_payments_immutable
  BEFORE UPDATE OR DELETE ON public.invoice_payments
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_invoice_ledger_mutation();

DROP TRIGGER IF EXISTS trg_invoice_audit_logs_immutable ON public.invoice_audit_logs;
CREATE TRIGGER trg_invoice_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.invoice_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_invoice_ledger_mutation();

-- ---------------------------------------------------------------------------
-- 8. Secure Admin-Only RPCs
-- ---------------------------------------------------------------------------

-- Helper to assert authenticated admin inside RPCs
CREATE OR REPLACE FUNCTION public.assert_invoice_admin()
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  v_user_id uuid;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = v_user_id AND role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  RETURN v_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.assert_invoice_admin() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.assert_invoice_admin() TO postgres;

-- 8A. Update business profile details (protects GST locks)
CREATE OR REPLACE FUNCTION public.update_business_profile(
  p_business_profile_id uuid,
  p_payload             jsonb
)
  RETURNS public.business_profiles
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  v_existing public.business_profiles;
  v_updated  public.business_profiles;
  v_gstin    text;
BEGIN
  PERFORM public.assert_invoice_admin();

  SELECT * INTO v_existing
  FROM public.business_profiles
  WHERE id = p_business_profile_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Business profile not found' USING ERRCODE = 'P0002';
  END IF;

  -- Shivaay Enterprise can never store a GSTIN or enable GST.
  v_gstin := CASE
    WHEN v_existing.code = 'shivaay_enterprise' THEN NULL
    ELSE NULLIF(btrim(COALESCE(p_payload->>'gstin', '')), '')
  END;

  UPDATE public.business_profiles
  SET
    name                = COALESCE(NULLIF(btrim(p_payload->>'name'), ''), v_existing.name),
    legal_name          = COALESCE(NULLIF(btrim(p_payload->>'legal_name'), ''), v_existing.legal_name),
    tagline             = NULLIF(btrim(COALESCE(p_payload->>'tagline', '')), ''),
    address_line1       = NULLIF(btrim(COALESCE(p_payload->>'address_line1', '')), ''),
    address_line2       = NULLIF(btrim(COALESCE(p_payload->>'address_line2', '')), ''),
    city                = NULLIF(btrim(COALESCE(p_payload->>'city', '')), ''),
    state               = NULLIF(btrim(COALESCE(p_payload->>'state', '')), ''),
    pincode             = NULLIF(btrim(COALESCE(p_payload->>'pincode', '')), ''),
    phone               = NULLIF(btrim(COALESCE(p_payload->>'phone', '')), ''),
    email               = NULLIF(btrim(COALESCE(p_payload->>'email', '')), ''),
    website             = NULLIF(btrim(COALESCE(p_payload->>'website', '')), ''),
    gstin               = v_gstin,
    pan                 = NULLIF(btrim(COALESCE(p_payload->>'pan', '')), ''),
    state_code          = NULLIF(btrim(COALESCE(p_payload->>'state_code', '')), ''),
    bank_name           = NULLIF(btrim(COALESCE(p_payload->>'bank_name', '')), ''),
    bank_account_name   = NULLIF(btrim(COALESCE(p_payload->>'bank_account_name', '')), ''),
    bank_account_number = NULLIF(btrim(COALESCE(p_payload->>'bank_account_number', '')), ''),
    bank_ifsc           = NULLIF(btrim(COALESCE(p_payload->>'bank_ifsc', '')), ''),
    upi_id              = NULLIF(btrim(COALESCE(p_payload->>'upi_id', '')), ''),
    default_terms       = NULLIF(btrim(COALESCE(p_payload->>'default_terms', '')), ''),
    default_footer      = NULLIF(btrim(COALESCE(p_payload->>'default_footer', '')), '')
  WHERE id = p_business_profile_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.update_business_profile(uuid, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.update_business_profile(uuid, jsonb) TO authenticated, postgres;

-- 8B. Save or update a Draft Invoice (does NOT deduct stock)
CREATE OR REPLACE FUNCTION public.save_invoice_draft(
  p_payload jsonb
)
  RETURNS public.invoices
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  v_user_id               uuid;
  v_invoice_id            uuid;
  v_existing              public.invoices;
  v_biz                   public.business_profiles;
  v_theme_id              uuid;
  v_invoice_date          date;
  v_due_date              date;
  v_is_walk_in            boolean;
  v_save_customer         boolean;
  v_customer_id           uuid;
  v_customer_name         text;
  v_customer_phone        text;
  v_customer_email        text;
  v_customer_address      text;
  v_customer_gstin        text;
  v_norm_phone            text;
  v_overall_disc_type     text;
  v_overall_disc_val      numeric(12,2);
  v_overall_disc_amt      numeric(12,2);
  v_gross_amount          numeric(12,2) := 0;
  v_item_disc_total       numeric(12,2) := 0;
  v_subtotal              numeric(12,2) := 0;
  v_total_amount          numeric(12,2) := 0;
  v_items                 jsonb;
  v_item                  jsonb;
  v_idx                   integer := 0;
  v_prod                  record;
  v_qty                   integer;
  v_unit_price            numeric(12,2);
  v_line_disc_type        text;
  v_line_disc_val         numeric(12,2);
  v_line_gross            numeric(12,2);
  v_line_disc_amt         numeric(12,2);
  v_line_total            numeric(12,2);
  v_result                public.invoices;
BEGIN
  v_user_id := public.assert_invoice_admin();

  v_invoice_id := NULLIF(btrim(COALESCE(p_payload->>'id', '')), '')::uuid;

  IF v_invoice_id IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.invoices
    WHERE id = v_invoice_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Draft invoice not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_existing.status <> 'draft' THEN
      RAISE EXCEPTION 'Only draft invoices can be edited. Issued invoices are immutable.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Business profile
  SELECT * INTO v_biz
  FROM public.business_profiles
  WHERE id = (p_payload->>'business_profile_id')::uuid
    AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Valid business profile is required' USING ERRCODE = '22023';
  END IF;

  -- Theme (optional; fallback to business default)
  v_theme_id := NULLIF(btrim(COALESCE(p_payload->>'theme_id', '')), '')::uuid;
  IF v_theme_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.invoice_themes
      WHERE id = v_theme_id AND business_profile_id = v_biz.id
    ) THEN
      RAISE EXCEPTION 'Selected invoice theme does not belong to the chosen business profile'
        USING ERRCODE = '22023';
    END IF;
  ELSE
    SELECT id INTO v_theme_id
    FROM public.invoice_themes
    WHERE business_profile_id = v_biz.id AND is_default = true
    LIMIT 1;
  END IF;

  v_invoice_date := COALESCE(NULLIF(btrim(COALESCE(p_payload->>'invoice_date', '')), '')::date, CURRENT_DATE);
  v_due_date := NULLIF(btrim(COALESCE(p_payload->>'due_date', '')), '')::date;

  v_is_walk_in := COALESCE((p_payload->>'is_walk_in')::boolean, false);
  v_save_customer := COALESCE((p_payload->>'save_customer')::boolean, false);
  v_customer_id := NULLIF(btrim(COALESCE(p_payload->>'invoice_customer_id', '')), '')::uuid;
  v_customer_name := NULLIF(btrim(COALESCE(p_payload->>'customer_name', '')), '');
  IF v_customer_name IS NULL THEN
    IF v_is_walk_in THEN
      v_customer_name := 'Walk-in Customer';
    ELSE
      RAISE EXCEPTION 'Customer name is required' USING ERRCODE = '22023';
    END IF;
  END IF;

  v_customer_phone := NULLIF(btrim(COALESCE(p_payload->>'customer_phone', '')), '');
  v_customer_email := NULLIF(btrim(COALESCE(p_payload->>'customer_email', '')), '');
  v_customer_address := NULLIF(btrim(COALESCE(p_payload->>'customer_address', '')), '');
  v_customer_gstin := NULLIF(btrim(COALESCE(p_payload->>'customer_gstin', '')), '');

  -- Optionally save customer into invoice_customers for future autofill (never for anonymous walk-in without details)
  IF v_save_customer AND NOT v_is_walk_in THEN
    v_norm_phone := COALESCE(NULLIF(regexp_replace(COALESCE(v_customer_phone, ''), '\D', '', 'g'), ''), '');
    INSERT INTO public.invoice_customers (
      name, phone, email, billing_address, gstin, created_by
    )
    VALUES (
      v_customer_name, v_customer_phone, v_customer_email, v_customer_address, v_customer_gstin, v_user_id
    )
    ON CONFLICT (lower(btrim(name)), COALESCE(NULLIF(regexp_replace(COALESCE(phone, ''), '\D', '', 'g'), ''), ''))
    DO UPDATE SET
      phone           = COALESCE(EXCLUDED.phone, public.invoice_customers.phone),
      email           = COALESCE(EXCLUDED.email, public.invoice_customers.email),
      billing_address = COALESCE(EXCLUDED.billing_address, public.invoice_customers.billing_address),
      gstin           = COALESCE(EXCLUDED.gstin, public.invoice_customers.gstin)
    RETURNING id INTO v_customer_id;
  END IF;

  -- Validate items
  v_items := p_payload->'items';
  IF v_items IS NULL OR jsonb_typeof(v_items) <> 'array' OR jsonb_array_length(v_items) = 0 THEN
    RAISE EXCEPTION 'At least one product line item is required' USING ERRCODE = '22023';
  END IF;

  -- Upsert header first with placeholder totals, then insert items and compute authoritative totals
  IF v_invoice_id IS NULL THEN
    INSERT INTO public.invoices (
      business_profile_id,
      theme_id,
      invoice_customer_id,
      status,
      payment_status,
      invoice_date,
      due_date,
      is_walk_in,
      customer_name,
      customer_phone,
      customer_email,
      customer_address,
      customer_gstin,
      notes,
      terms_and_conditions,
      created_by
    )
    VALUES (
      v_biz.id,
      v_theme_id,
      v_customer_id,
      'draft',
      'unpaid',
      v_invoice_date,
      v_due_date,
      v_is_walk_in,
      v_customer_name,
      v_customer_phone,
      v_customer_email,
      v_customer_address,
      v_customer_gstin,
      NULLIF(btrim(COALESCE(p_payload->>'notes', '')), ''),
      NULLIF(btrim(COALESCE(p_payload->>'terms_and_conditions', '')), ''),
      v_user_id
    )
    RETURNING id INTO v_invoice_id;
  ELSE
    UPDATE public.invoices
    SET
      business_profile_id  = v_biz.id,
      theme_id             = v_theme_id,
      invoice_customer_id  = v_customer_id,
      invoice_date         = v_invoice_date,
      due_date             = v_due_date,
      is_walk_in           = v_is_walk_in,
      customer_name        = v_customer_name,
      customer_phone       = v_customer_phone,
      customer_email       = v_customer_email,
      customer_address     = v_customer_address,
      customer_gstin       = v_customer_gstin,
      notes                = NULLIF(btrim(COALESCE(p_payload->>'notes', '')), ''),
      terms_and_conditions = NULLIF(btrim(COALESCE(p_payload->>'terms_and_conditions', '')), '')
    WHERE id = v_invoice_id;

    DELETE FROM public.invoice_items WHERE invoice_id = v_invoice_id;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(v_items)
  LOOP
    v_idx := v_idx + 1;

    SELECT id, name, sku, stock_unit, price, archived_at
    INTO v_prod
    FROM public.products
    WHERE id = (v_item->>'product_id')::uuid;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product not found in line %', v_idx USING ERRCODE = 'P0002';
    END IF;

    IF v_prod.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'Archived product cannot be added to an invoice: %', v_prod.name
        USING ERRCODE = '22023';
    END IF;

    v_qty := (v_item->>'quantity')::integer;
    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Quantity must be a positive whole number for %', v_prod.name USING ERRCODE = '22023';
    END IF;

    v_unit_price := ROUND(COALESCE((v_item->>'unit_price')::numeric, v_prod.price, 0), 2);
    IF v_unit_price < 0 THEN
      RAISE EXCEPTION 'Unit price cannot be negative for %', v_prod.name USING ERRCODE = '22023';
    END IF;

    v_line_disc_type := COALESCE(NULLIF(btrim(COALESCE(v_item->>'discount_type', '')), ''), 'none');
    IF v_line_disc_type NOT IN ('none', 'fixed', 'percent') THEN
      RAISE EXCEPTION 'Invalid line discount_type for %', v_prod.name USING ERRCODE = '22023';
    END IF;

    v_line_disc_val := ROUND(COALESCE((v_item->>'discount_value')::numeric, 0), 2);
    IF v_line_disc_val < 0 OR (v_line_disc_type = 'percent' AND v_line_disc_val > 100) THEN
      RAISE EXCEPTION 'Invalid line discount value for %', v_prod.name USING ERRCODE = '22023';
    END IF;

    v_line_gross := ROUND(v_unit_price * v_qty, 2);

    IF v_line_disc_type = 'none' THEN
      v_line_disc_val := 0;
      v_line_disc_amt := 0;
    ELSIF v_line_disc_type = 'percent' THEN
      v_line_disc_amt := ROUND(v_line_gross * v_line_disc_val / 100.0, 2);
    ELSE
      v_line_disc_amt := LEAST(v_line_gross, v_line_disc_val);
    END IF;

    v_line_total := GREATEST(0, ROUND(v_line_gross - v_line_disc_amt, 2));

    v_gross_amount := v_gross_amount + v_line_gross;
    v_item_disc_total := v_item_disc_total + v_line_disc_amt;
    v_subtotal := v_subtotal + v_line_total;

    INSERT INTO public.invoice_items (
      invoice_id,
      sort_order,
      product_id,
      product_name_snapshot,
      sku_snapshot,
      stock_unit_snapshot,
      master_unit_price,
      unit_price,
      quantity,
      discount_type,
      discount_value,
      discount_amount,
      line_gross,
      line_total
    )
    VALUES (
      v_invoice_id,
      v_idx,
      v_prod.id,
      v_prod.name,
      v_prod.sku,
      COALESCE(v_prod.stock_unit, 'pcs'),
      v_prod.price,
      v_unit_price,
      v_qty,
      v_line_disc_type,
      v_line_disc_val,
      v_line_disc_amt,
      v_line_gross,
      v_line_total
    );
  END LOOP;

  -- Overall discount calculation
  v_overall_disc_type := COALESCE(NULLIF(btrim(COALESCE(p_payload->>'overall_discount_type', '')), ''), 'none');
  IF v_overall_disc_type NOT IN ('none', 'fixed', 'percent') THEN
    RAISE EXCEPTION 'Invalid overall_discount_type' USING ERRCODE = '22023';
  END IF;

  v_overall_disc_val := ROUND(COALESCE((p_payload->>'overall_discount_value')::numeric, 0), 2);
  IF v_overall_disc_val < 0 OR (v_overall_disc_type = 'percent' AND v_overall_disc_val > 100) THEN
    RAISE EXCEPTION 'Invalid overall discount value' USING ERRCODE = '22023';
  END IF;

  IF v_overall_disc_type = 'none' THEN
    v_overall_disc_val := 0;
    v_overall_disc_amt := 0;
  ELSIF v_overall_disc_type = 'percent' THEN
    v_overall_disc_amt := ROUND(v_subtotal * v_overall_disc_val / 100.0, 2);
  ELSE
    v_overall_disc_amt := LEAST(v_subtotal, v_overall_disc_val);
  END IF;

  -- GST is strictly 0 when business_profile.gst_enabled = false (enforced for both Shivaay & Siddhi V1)
  v_total_amount := GREATEST(0, ROUND(v_subtotal - v_overall_disc_amt, 2));

  UPDATE public.invoices
  SET
    gross_amount            = v_gross_amount,
    item_discount_total     = v_item_disc_total,
    subtotal                = v_subtotal,
    overall_discount_type   = v_overall_disc_type,
    overall_discount_value  = v_overall_disc_val,
    overall_discount_amount = v_overall_disc_amt,
    tax_amount              = 0,
    total_amount            = v_total_amount,
    amount_received         = 0,
    outstanding_amount      = v_total_amount,
    payment_status          = 'unpaid'
  WHERE id = v_invoice_id
  RETURNING * INTO v_result;

  INSERT INTO public.invoice_audit_logs (invoice_id, action, actor_id, details)
  VALUES (
    v_invoice_id,
    CASE WHEN v_existing.id IS NULL THEN 'draft_created' ELSE 'draft_updated' END,
    v_user_id,
    jsonb_build_object(
      'business_code', v_biz.code,
      'customer_name', v_customer_name,
      'total_amount', v_total_amount,
      'item_count', v_idx
    )
  );

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.save_invoice_draft(jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.save_invoice_draft(jsonb) TO authenticated, postgres;

-- 8C. Issue Draft Invoice Atomically (single tx: number generation + stock deduction + snapshot freeze)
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
  -- If any product is archived or has insufficient stock, record_inventory_movement raises
  -- and the entire transaction (including earlier lines and sequence increment) rolls back.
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
      'logo_url', v_theme.logo_url,
      'signature_url', v_theme.signature_url,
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

-- 8D. Record Payment on an Issued Invoice
CREATE OR REPLACE FUNCTION public.record_invoice_payment(
  p_invoice_id        uuid,
  p_amount            numeric,
  p_payment_date      date,
  p_payment_method    text,
  p_reference_number  text DEFAULT NULL,
  p_notes             text DEFAULT NULL,
  p_client_request_id uuid DEFAULT NULL
)
  RETURNS public.invoice_payments
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  v_user_id           uuid;
  v_existing          public.invoice_payments;
  v_invoice           public.invoices;
  v_clean_amount      numeric(12,2);
  v_new_received      numeric(12,2);
  v_new_outstanding   numeric(12,2);
  v_new_pay_status    text;
  v_payment           public.invoice_payments;
BEGIN
  v_user_id := public.assert_invoice_admin();

  IF p_invoice_id IS NULL THEN
    RAISE EXCEPTION 'invoice_id is required' USING ERRCODE = '22023';
  END IF;

  IF p_client_request_id IS NULL THEN
    RAISE EXCEPTION 'client_request_id is required' USING ERRCODE = '22023';
  END IF;

  v_clean_amount := ROUND(COALESCE(p_amount, 0), 2);
  IF v_clean_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than 0' USING ERRCODE = '22023';
  END IF;

  IF p_payment_method IS NULL OR p_payment_method NOT IN ('Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other') THEN
    RAISE EXCEPTION 'Invalid payment method' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_client_request_id::text, 3)
  );

  SELECT * INTO v_existing
  FROM public.invoice_payments
  WHERE client_request_id = p_client_request_id;

  IF FOUND THEN
    IF v_existing.invoice_id <> p_invoice_id
       OR v_existing.amount <> v_clean_amount
       OR v_existing.payment_method <> p_payment_method THEN
      RAISE EXCEPTION 'Idempotency conflict: client_request_id already used for another payment'
        USING ERRCODE = '23505';
    END IF;
    RETURN v_existing;
  END IF;

  SELECT * INTO v_invoice
  FROM public.invoices
  WHERE id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_invoice.status <> 'issued' THEN
    RAISE EXCEPTION 'Payments can only be recorded on issued invoices (current status: %)', v_invoice.status
      USING ERRCODE = '22023';
  END IF;

  IF v_invoice.amount_received + v_clean_amount > v_invoice.total_amount THEN
    RAISE EXCEPTION 'Payment exceeds remaining outstanding balance of %', v_invoice.outstanding_amount
      USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('app.invoice_rpc_active', 'true', true);

  INSERT INTO public.invoice_payments (
    invoice_id,
    amount,
    payment_date,
    payment_method,
    reference_number,
    notes,
    client_request_id,
    created_by
  )
  VALUES (
    p_invoice_id,
    v_clean_amount,
    COALESCE(p_payment_date, CURRENT_DATE),
    p_payment_method,
    NULLIF(btrim(COALESCE(p_reference_number, '')), ''),
    NULLIF(btrim(COALESCE(p_notes, '')), ''),
    p_client_request_id,
    v_user_id
  )
  RETURNING * INTO v_payment;

  v_new_received := ROUND(v_invoice.amount_received + v_clean_amount, 2);
  v_new_outstanding := GREATEST(0, ROUND(v_invoice.total_amount - v_new_received, 2));
  v_new_pay_status := CASE
    WHEN v_new_outstanding = 0 THEN 'paid'
    WHEN v_new_received > 0 THEN 'partial'
    ELSE 'unpaid'
  END;

  UPDATE public.invoices
  SET
    amount_received    = v_new_received,
    outstanding_amount = v_new_outstanding,
    payment_status     = v_new_pay_status
  WHERE id = p_invoice_id;

  INSERT INTO public.invoice_audit_logs (invoice_id, action, actor_id, details)
  VALUES (
    p_invoice_id,
    'payment_recorded',
    v_user_id,
    jsonb_build_object(
      'payment_id', v_payment.id,
      'amount', v_clean_amount,
      'payment_method', p_payment_method,
      'payment_date', v_payment.payment_date,
      'reference_number', v_payment.reference_number,
      'payment_status', v_new_pay_status
    )
  );

  RETURN v_payment;
END;
$$;

REVOKE ALL ON FUNCTION public.record_invoice_payment(uuid, numeric, date, text, text, text, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.record_invoice_payment(uuid, numeric, date, text, text, text, uuid) TO authenticated, postgres;

-- 8E. Cancel an Issued Invoice & Atomically Restore Stock (including archived products)
CREATE OR REPLACE FUNCTION public.cancel_invoice(
  p_invoice_id            uuid,
  p_reason                text,
  p_confirm_restore_stock boolean,
  p_cancel_request_id     uuid
)
  RETURNS public.invoices
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  v_user_id       uuid;
  v_clean_reason  text;
  v_existing_req  public.invoices;
  v_invoice       public.invoices;
  v_item          record;
  v_movement      public.inventory_movements;
  v_restore_req   uuid;
  v_result        public.invoices;
BEGIN
  v_user_id := public.assert_invoice_admin();

  IF p_invoice_id IS NULL THEN
    RAISE EXCEPTION 'invoice_id is required' USING ERRCODE = '22023';
  END IF;

  IF p_cancel_request_id IS NULL THEN
    RAISE EXCEPTION 'cancel_request_id is required' USING ERRCODE = '22023';
  END IF;

  v_clean_reason := NULLIF(btrim(COALESCE(p_reason, '')), '');
  IF v_clean_reason IS NULL THEN
    RAISE EXCEPTION 'A cancellation reason is required' USING ERRCODE = '22023';
  END IF;

  IF p_confirm_restore_stock IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Explicit confirmation is required before restoring stock for a cancelled invoice'
      USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_cancel_request_id::text, 4)
  );
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_invoice_id::text, 5)
  );

  -- Idempotency check by cancel_request_id
  SELECT * INTO v_existing_req
  FROM public.invoices
  WHERE cancel_request_id = p_cancel_request_id;

  IF FOUND THEN
    IF v_existing_req.id <> p_invoice_id THEN
      RAISE EXCEPTION 'Idempotency conflict: cancel_request_id already used for another invoice'
        USING ERRCODE = '23505';
    END IF;
    RETURN v_existing_req;
  END IF;

  SELECT * INTO v_invoice
  FROM public.invoices
  WHERE id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_invoice.status = 'draft' THEN
    RAISE EXCEPTION 'Draft invoices cannot be cancelled; edit or delete the draft instead'
      USING ERRCODE = '22023';
  END IF;

  IF v_invoice.status = 'cancelled' OR v_invoice.stock_restored THEN
    RAISE EXCEPTION 'Invoice % is already cancelled and stock restoration has already completed',
      v_invoice.invoice_number
      USING ERRCODE = '23505';
  END IF;

  PERFORM set_config('app.invoice_rpc_active', 'true', true);

  -- Compensating inventory movements in deterministic product_id order.
  -- Safely restores stock even if a product was archived after issuance.
  IF v_invoice.stock_deducted THEN
    FOR v_item IN
      SELECT ii.*
      FROM public.invoice_items ii
      WHERE ii.invoice_id = v_invoice.id
      ORDER BY ii.product_id ASC, ii.sort_order ASC, ii.id ASC
    LOOP
      IF v_item.restore_movement_id IS NULL THEN
        v_restore_req := md5('invoice_cancel:' || v_invoice.id::text || ':' || v_item.id::text)::uuid;

        SELECT * INTO v_movement
        FROM public.record_inventory_movement(
          v_item.product_id,
          'invoice_cancellation',
          v_item.quantity,
          'Cancelled Invoice ' || v_invoice.invoice_number || ': ' || v_clean_reason,
          v_restore_req
        );

        UPDATE public.invoice_items
        SET restore_movement_id = v_movement.id
        WHERE id = v_item.id;
      END IF;
    END LOOP;
  END IF;

  UPDATE public.invoices
  SET
    status              = 'cancelled',
    cancel_request_id   = p_cancel_request_id,
    cancelled_at        = now(),
    cancelled_by        = v_user_id,
    cancellation_reason = v_clean_reason,
    stock_restored      = true
  WHERE id = v_invoice.id
  RETURNING * INTO v_result;

  INSERT INTO public.invoice_audit_logs (invoice_id, action, actor_id, details)
  VALUES (
    v_invoice.id,
    'cancelled',
    v_user_id,
    jsonb_build_object(
      'invoice_number', v_invoice.invoice_number,
      'reason', v_clean_reason,
      'stock_restored', true
    )
  );

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_invoice(uuid, text, boolean, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.cancel_invoice(uuid, text, boolean, uuid) TO authenticated, postgres;

-- 8F. Delete Draft Invoice (never issued or cancelled)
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

  DELETE FROM public.invoices WHERE id = p_invoice_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_invoice_draft(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.delete_invoice_draft(uuid) TO authenticated, postgres;

-- 8G. Atomically set default theme for a business profile
CREATE OR REPLACE FUNCTION public.set_default_invoice_theme(
  p_theme_id uuid
)
  RETURNS public.invoice_themes
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  v_theme  public.invoice_themes;
  v_result public.invoice_themes;
BEGIN
  PERFORM public.assert_invoice_admin();

  SELECT * INTO v_theme
  FROM public.invoice_themes
  WHERE id = p_theme_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice theme not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.invoice_themes
  SET is_default = false
  WHERE business_profile_id = v_theme.business_profile_id
    AND is_default = true
    AND id <> v_theme.id;

  UPDATE public.invoice_themes
  SET is_default = true
  WHERE id = v_theme.id
  RETURNING * INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.set_default_invoice_theme(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.set_default_invoice_theme(uuid) TO authenticated, postgres;
