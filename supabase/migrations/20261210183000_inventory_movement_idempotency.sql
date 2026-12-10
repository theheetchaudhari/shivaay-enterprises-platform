-- =============================================================================
-- Migration: inventory_movement_idempotency
-- Branch:    feature/inventory-management
-- Purpose:
--   Add server-side idempotency to public.inventory_movements and
--   public.record_inventory_movement using client_request_id so that:
--     1. Retrying the same request (same client_request_id and same payload)
--        returns the existing movement record without mutating stock again.
--     2. Reusing a client_request_id with different transaction details is
--        safely rejected.
--     3. Concurrent duplicate requests are serialized with a transaction-level
--        advisory lock and backed by a UNIQUE constraint.
-- =============================================================================

-- 1. Add nullable client_request_id column (preserves existing historical rows)
ALTER TABLE public.inventory_movements
  ADD COLUMN IF NOT EXISTS client_request_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'inventory_movements_client_request_id_key'
      AND conrelid = 'public.inventory_movements'::regclass
  ) THEN
    ALTER TABLE public.inventory_movements
      ADD CONSTRAINT inventory_movements_client_request_id_key
      UNIQUE (client_request_id);
  END IF;
END;
$$;

-- 2. Replace the 4-argument RPC with the idempotent 5-argument RPC
DROP FUNCTION IF EXISTS public.record_inventory_movement(uuid, text, integer, text);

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
  v_user_id        uuid;
  v_product        record;
  v_balance        record;
  v_quantity_after integer;
  v_clean_reason   text;
  v_existing       public.inventory_movements;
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
  IF p_client_request_id IS NULL THEN
    RAISE EXCEPTION 'client_request_id is required' USING ERRCODE = '22023';
  END IF;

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

  -- 3. Serialize concurrent requests sharing the same client_request_id
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_client_request_id::text, 0)
  );

  -- 4. Idempotency check: return existing movement if payload matches, reject if mismatched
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

  -- 5. Verify product exists and is not archived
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

  -- 6. Ensure balance row exists and lock it FOR UPDATE to serialize concurrent adjustments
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

COMMENT ON FUNCTION public.record_inventory_movement(uuid, text, integer, text, uuid) IS
  'Admin-only idempotent RPC: serializes duplicate client_request_id calls via advisory lock + unique constraint, locks inventory_balances FOR UPDATE, prevents negative stock, updates quantity, and appends an inventory_movements audit row.';
