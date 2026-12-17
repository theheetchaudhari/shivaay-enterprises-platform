-- =============================================================================
-- Migration: inventory_foundation (DRAFT — DO NOT APPLY WITHOUT REVIEW)
-- Branch:    feature/inventory-management
-- Phase:     Phase 1 — Inventory Management Foundation
-- Purpose:
--   1. Extend public.products with unique auto-generated SKUs (SHV-0001...),
--      stock_unit (default 'pcs'), and archival metadata (archived_at,
--      archived_by) while preserving all existing columns and data.
--   2. Create public.inventory_balances (single-warehouse, one row per product,
--      integer quantities >= 0, configurable low_stock_threshold).
--   3. Create public.inventory_movements (append-only stock movement audit log
--      for 'stock_in' and 'adjustment' operations).
--   4. Provide concurrency-safe SECURITY DEFINER RPCs for stock movements,
--      low-stock threshold updates, and product archival.
--   5. Backfill existing products with SKUs (preserving any existing SKUs) and
--      zero-stock inventory_balances rows.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Sequence & SKU generation helper
-- ---------------------------------------------------------------------------

CREATE SEQUENCE IF NOT EXISTS public.product_sku_seq
  AS bigint
  START WITH 1
  INCREMENT BY 1
  NO MINVALUE
  NO MAXVALUE
  CACHE 1;

REVOKE ALL ON SEQUENCE public.product_sku_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE, SELECT ON SEQUENCE public.product_sku_seq TO postgres;

CREATE OR REPLACE FUNCTION public.generate_product_sku()
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  v_seq bigint;
  v_sku text;
BEGIN
  LOOP
    v_seq := nextval('public.product_sku_seq');
    -- Pad to at least 4 digits (SHV-0001 .. SHV-9999, then SHV-10000 without truncation).
    v_sku := 'SHV-' || lpad(v_seq::text, GREATEST(4, length(v_seq::text)), '0');

    EXIT WHEN NOT EXISTS (
      SELECT 1
      FROM public.products
      WHERE sku = v_sku
    );
  END LOOP;

  RETURN v_sku;
END;
$$;

REVOKE ALL ON FUNCTION public.generate_product_sku() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.generate_product_sku() TO postgres;

COMMENT ON FUNCTION public.generate_product_sku() IS
  'Generates a unique, concurrency-safe SKU in SHV-0001 format using product_sku_seq and collision checking.';

-- ---------------------------------------------------------------------------
-- 2. Extend public.products (preserving all existing columns and rows)
-- ---------------------------------------------------------------------------

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS sku         text,
  ADD COLUMN IF NOT EXISTS stock_unit  text NOT NULL DEFAULT 'pcs',
  ADD COLUMN IF NOT EXISTS archived_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS archived_by uuid;

-- Add foreign key for archived_by (nullable; SET NULL if auth user is ever removed).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'products_archived_by_fkey'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_archived_by_fkey
      FOREIGN KEY (archived_by) REFERENCES auth.users(id) ON DELETE SET NULL;
  END IF;
END;
$$;

-- Advance sequence past any pre-existing SHV-XXXX SKUs, then backfill missing SKUs.
DO $$
DECLARE
  v_max_existing bigint;
  r_prod         record;
BEGIN
  SELECT COALESCE(
    MAX((substring(sku FROM '^SHV-([0-9]+)$'))::bigint),
    0
  )
  INTO v_max_existing
  FROM public.products
  WHERE sku ~ '^SHV-[0-9]+$';

  IF v_max_existing > 0 THEN
    PERFORM setval('public.product_sku_seq', v_max_existing, true);
  END IF;

  FOR r_prod IN
    SELECT id
    FROM public.products
    WHERE sku IS NULL OR btrim(sku) = ''
    ORDER BY created_at ASC, id ASC
  LOOP
    UPDATE public.products
    SET sku = public.generate_product_sku()
    WHERE id = r_prod.id;
  END LOOP;
END;
$$;

-- Enforce NOT NULL, non-empty, and uniqueness on products.sku, stock_unit, and archive consistency.
ALTER TABLE public.products
  ALTER COLUMN sku SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'products_sku_key'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_sku_key UNIQUE (sku);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'products_sku_not_blank_check'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_sku_not_blank_check CHECK (btrim(sku) <> '');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'products_stock_unit_not_blank_check'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_stock_unit_not_blank_check CHECK (btrim(stock_unit) <> '');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'products_archived_inactive_check'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_archived_inactive_check CHECK (archived_at IS NULL OR is_active = false);
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_products_active_unarchived
  ON public.products (created_at DESC)
  WHERE archived_at IS NULL;

-- Trigger: auto-assign SKU on INSERT when omitted/blank, and trim provided SKUs.
CREATE OR REPLACE FUNCTION public.assign_product_sku()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
AS $$
BEGIN
  IF NEW.sku IS NULL OR btrim(NEW.sku) = '' THEN
    NEW.sku := public.generate_product_sku();
  ELSE
    NEW.sku := btrim(NEW.sku);
  END IF;

  IF NEW.stock_unit IS NULL OR btrim(NEW.stock_unit) = '' THEN
    NEW.stock_unit := 'pcs';
  ELSE
    NEW.stock_unit := btrim(NEW.stock_unit);
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.assign_product_sku() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.assign_product_sku() TO postgres;

DROP TRIGGER IF EXISTS trg_products_assign_sku ON public.products;
CREATE TRIGGER trg_products_assign_sku
  BEFORE INSERT ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.assign_product_sku();

-- Keep products.updated_at current on every update (reuses public.set_updated_at()).
DROP TRIGGER IF EXISTS trg_products_updated_at ON public.products;
CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Create public.inventory_balances (one row per product, single warehouse)
-- ---------------------------------------------------------------------------

CREATE TABLE public.inventory_balances (
  id                  uuid                     NOT NULL DEFAULT gen_random_uuid(),
  product_id          uuid                     NOT NULL,
  quantity            integer                  NOT NULL DEFAULT 0,
  -- Default 0: low-stock alerts are opt-in until configured per product.
  low_stock_threshold integer                  NOT NULL DEFAULT 0,
  created_at          timestamp with time zone NOT NULL DEFAULT now(),
  updated_at          timestamp with time zone NOT NULL DEFAULT now(),

  CONSTRAINT inventory_balances_pkey PRIMARY KEY (id),
  CONSTRAINT inventory_balances_product_id_key UNIQUE (product_id),
  CONSTRAINT inventory_balances_product_id_fkey
    FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE RESTRICT,
  CONSTRAINT inventory_balances_quantity_non_negative_check
    CHECK (quantity >= 0),
  CONSTRAINT inventory_balances_low_stock_threshold_non_negative_check
    CHECK (low_stock_threshold >= 0)
);

ALTER TABLE public.inventory_balances
  ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_inventory_balances_low_stock
  ON public.inventory_balances (quantity, low_stock_threshold)
  WHERE quantity <= low_stock_threshold;

DROP TRIGGER IF EXISTS trg_inventory_balances_updated_at ON public.inventory_balances;
CREATE TRIGGER trg_inventory_balances_updated_at
  BEFORE UPDATE ON public.inventory_balances
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Auto-create zero-stock balance row whenever a new product is inserted.
CREATE OR REPLACE FUNCTION public.handle_new_product_inventory()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
AS $$
BEGIN
  INSERT INTO public.inventory_balances (product_id, quantity)
  VALUES (NEW.id, 0)
  ON CONFLICT (product_id) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_product_inventory() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.handle_new_product_inventory() TO postgres;

DROP TRIGGER IF EXISTS trg_products_create_inventory_balance ON public.products;
CREATE TRIGGER trg_products_create_inventory_balance
  AFTER INSERT ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_product_inventory();

-- Backfill zero-stock inventory_balances for all existing products.
INSERT INTO public.inventory_balances (product_id, quantity)
SELECT id, 0
FROM public.products
ON CONFLICT (product_id) DO NOTHING;

-- RLS policies for inventory_balances: admins can read; mutations happen only via RPCs.
CREATE POLICY "Admins can view inventory balances"
  ON public.inventory_balances
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE profiles.id = (SELECT auth.uid() AS uid)
        AND profiles.role = 'admin'::text
    )
  );

-- Explicit privileges: strip default privileges, allow SELECT only for authenticated (enforced by admin RLS).
REVOKE ALL ON TABLE public.inventory_balances FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.inventory_balances TO authenticated;
GRANT ALL ON TABLE public.inventory_balances TO postgres;

-- ---------------------------------------------------------------------------
-- 4. Create public.inventory_movements (permanent, append-only history)
-- ---------------------------------------------------------------------------

CREATE TABLE public.inventory_movements (
  id                    uuid                     NOT NULL DEFAULT gen_random_uuid(),
  product_id            uuid                     NOT NULL,
  product_name_snapshot text                     NOT NULL,
  movement_type         text                     NOT NULL,
  quantity_delta        integer                  NOT NULL,
  quantity_before       integer                  NOT NULL,
  quantity_after        integer                  NOT NULL,
  reason                text                     NOT NULL,
  created_by            uuid                     NOT NULL,
  created_at            timestamp with time zone NOT NULL DEFAULT now(),

  CONSTRAINT inventory_movements_pkey PRIMARY KEY (id),
  CONSTRAINT inventory_movements_product_id_fkey
    FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE RESTRICT,
  CONSTRAINT inventory_movements_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE RESTRICT,
  CONSTRAINT inventory_movements_product_name_not_blank_check
    CHECK (btrim(product_name_snapshot) <> ''),
  CONSTRAINT inventory_movements_movement_type_check
    CHECK (movement_type IN ('stock_in', 'adjustment')),
  CONSTRAINT inventory_movements_quantity_delta_nonzero_check
    CHECK (quantity_delta <> 0),
  CONSTRAINT inventory_movements_stock_in_positive_check
    CHECK (movement_type <> 'stock_in' OR quantity_delta > 0),
  CONSTRAINT inventory_movements_reason_not_blank_check
    CHECK (btrim(reason) <> ''),
  CONSTRAINT inventory_movements_quantity_before_non_negative_check
    CHECK (quantity_before >= 0),
  CONSTRAINT inventory_movements_quantity_after_non_negative_check
    CHECK (quantity_after >= 0),
  CONSTRAINT inventory_movements_balance_math_check
    CHECK (quantity_after = quantity_before + quantity_delta)
);

ALTER TABLE public.inventory_movements
  ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_inventory_movements_product_created_at
  ON public.inventory_movements (product_id, created_at DESC);

CREATE INDEX idx_inventory_movements_created_at
  ON public.inventory_movements (created_at DESC);

CREATE INDEX idx_inventory_movements_created_by
  ON public.inventory_movements (created_by);

-- Defense-in-depth: make inventory_movements strictly append-only at the DB layer.
CREATE OR REPLACE FUNCTION public.prevent_inventory_movement_mutation()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
AS $$
BEGIN
  RAISE EXCEPTION 'inventory_movements is append-only and cannot be modified or deleted'
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_inventory_movement_mutation() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.prevent_inventory_movement_mutation() TO postgres;

DROP TRIGGER IF EXISTS trg_inventory_movements_immutable ON public.inventory_movements;
CREATE TRIGGER trg_inventory_movements_immutable
  BEFORE UPDATE OR DELETE ON public.inventory_movements
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_inventory_movement_mutation();

-- RLS policies for inventory_movements: admins can read only; inserts happen only via RPC.
CREATE POLICY "Admins can view inventory movements"
  ON public.inventory_movements
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE profiles.id = (SELECT auth.uid() AS uid)
        AND profiles.role = 'admin'::text
    )
  );

-- Explicit privileges: strip default privileges, allow SELECT only for authenticated (enforced by admin RLS).
REVOKE ALL ON TABLE public.inventory_movements FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.inventory_movements TO authenticated;
GRANT ALL ON TABLE public.inventory_movements TO postgres;

-- ---------------------------------------------------------------------------
-- 5. Secure RPCs (SECURITY DEFINER, fixed search_path, row-level locking)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.record_inventory_movement(
  p_product_id     uuid,
  p_movement_type  text,
  p_quantity_delta integer,
  p_reason         text DEFAULT NULL
)
  RETURNS public.inventory_movements
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  v_user_id        uuid;
  v_product        record;
  v_balance        record;
  v_quantity_after integer;
  v_clean_reason   text;
  v_movement       public.inventory_movements;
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

  -- 2. Validate inputs
  IF p_product_id IS NULL THEN
    RAISE EXCEPTION 'product_id is required' USING ERRCODE = '22023';
  END IF;

  IF p_movement_type IS NULL OR p_movement_type NOT IN ('stock_in', 'adjustment') THEN
    RAISE EXCEPTION 'Invalid movement_type: %. Must be stock_in or adjustment', p_movement_type
      USING ERRCODE = '22023';
  END IF;

  IF p_quantity_delta IS NULL OR p_quantity_delta = 0 THEN
    RAISE EXCEPTION 'quantity_delta must be a non-zero integer' USING ERRCODE = '22023';
  END IF;

  IF p_movement_type = 'stock_in' AND p_quantity_delta <= 0 THEN
    RAISE EXCEPTION 'stock_in quantity_delta must be positive' USING ERRCODE = '22023';
  END IF;

  v_clean_reason := NULLIF(btrim(p_reason), '');
  IF v_clean_reason IS NULL THEN
    RAISE EXCEPTION 'A non-empty reason is required for all stock movements' USING ERRCODE = '22023';
  END IF;

  -- 3. Verify product exists and is not archived
  SELECT id, name, archived_at
  INTO v_product
  FROM public.products
  WHERE id = p_product_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found: %', p_product_id USING ERRCODE = 'P0002';
  END IF;

  IF v_product.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot record stock movement for archived product: %', v_product.name
      USING ERRCODE = '22023';
  END IF;

  -- 4. Ensure balance row exists and lock it FOR UPDATE to serialize concurrent adjustments
  INSERT INTO public.inventory_balances (product_id, quantity)
  VALUES (p_product_id, 0)
  ON CONFLICT (product_id) DO NOTHING;

  SELECT id, quantity
  INTO v_balance
  FROM public.inventory_balances
  WHERE product_id = p_product_id
  FOR UPDATE;

  -- 5. Compute and validate new balance (prevent negative stock)
  v_quantity_after := v_balance.quantity + p_quantity_delta;
  IF v_quantity_after < 0 THEN
    RAISE EXCEPTION 'Insufficient stock for %: current balance is %, requested delta is %',
      v_product.name, v_balance.quantity, p_quantity_delta
      USING ERRCODE = '22003';
  END IF;

  -- 6. Update balance and append immutable movement record atomically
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
    created_by
  )
  VALUES (
    p_product_id,
    v_product.name,
    p_movement_type,
    p_quantity_delta,
    v_balance.quantity,
    v_quantity_after,
    v_clean_reason,
    v_user_id
  )
  RETURNING * INTO v_movement;

  RETURN v_movement;
END;
$$;

REVOKE ALL ON FUNCTION public.record_inventory_movement(uuid, text, integer, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.record_inventory_movement(uuid, text, integer, text) TO authenticated, postgres;

COMMENT ON FUNCTION public.record_inventory_movement(uuid, text, integer, text) IS
  'Admin-only RPC: atomically locks inventory_balances FOR UPDATE, prevents negative stock, updates quantity, and appends an inventory_movements audit row.';

-- RPC: Configure per-product low-stock threshold without exposing direct UPDATE on inventory_balances.
CREATE OR REPLACE FUNCTION public.update_low_stock_threshold(
  p_product_id          uuid,
  p_low_stock_threshold integer
)
  RETURNS public.inventory_balances
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  v_user_id uuid;
  v_balance public.inventory_balances;
BEGIN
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

  IF p_product_id IS NULL THEN
    RAISE EXCEPTION 'product_id is required' USING ERRCODE = '22023';
  END IF;

  IF p_low_stock_threshold IS NULL OR p_low_stock_threshold < 0 THEN
    RAISE EXCEPTION 'low_stock_threshold must be 0 or greater' USING ERRCODE = '22023';
  END IF;

  UPDATE public.inventory_balances
  SET low_stock_threshold = p_low_stock_threshold
  WHERE product_id = p_product_id
  RETURNING * INTO v_balance;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inventory balance not found for product: %', p_product_id USING ERRCODE = 'P0002';
  END IF;

  RETURN v_balance;
END;
$$;

REVOKE ALL ON FUNCTION public.update_low_stock_threshold(uuid, integer) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.update_low_stock_threshold(uuid, integer) TO authenticated, postgres;

-- RPC: Archive a product safely instead of hard-deleting it.
CREATE OR REPLACE FUNCTION public.archive_product(
  p_product_id uuid
)
  RETURNS public.products
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  v_user_id uuid;
  v_product public.products;
BEGIN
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

  IF p_product_id IS NULL THEN
    RAISE EXCEPTION 'product_id is required' USING ERRCODE = '22023';
  END IF;

  UPDATE public.products
  SET archived_at = COALESCE(archived_at, now()),
      archived_by = COALESCE(archived_by, v_user_id),
      is_active   = false
  WHERE id = p_product_id
  RETURNING * INTO v_product;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found: %', p_product_id USING ERRCODE = 'P0002';
  END IF;

  RETURN v_product;
END;
$$;

REVOKE ALL ON FUNCTION public.archive_product(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.archive_product(uuid) TO authenticated, postgres;
