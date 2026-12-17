-- =============================================================================
-- Migration: restrict_public_products_columns
-- Purpose:
--   Prevent anonymous exposure of sensitive/internal product columns
--   (such as purchase_price, archived_by, sku, stock_unit, updated_at) on
--   public.products while preserving public catalog browsing and admin CRUD.
--
--   1. Revoke table-wide privileges on public.products from PUBLIC and anon,
--      and grant column-level SELECT only on safe public catalog columns.
--   2. Replace the permissive anon RLS policy ("Enable read access for all
--      users" USING (true)) with a policy restricted to active, unarchived
--      products (is_active = true AND archived_at IS NULL).
--   3. Preserve existing authenticated admin grants and RLS policies.
-- =============================================================================

REVOKE ALL ON TABLE public.products FROM PUBLIC, anon;

GRANT SELECT (
  id,
  name,
  description,
  price,
  image_url,
  is_active,
  archived_at,
  created_at
) ON TABLE public.products TO anon;

DROP POLICY IF EXISTS "Enable read access for all users" ON public.products;

CREATE POLICY "Anon can view active unarchived products"
  ON public.products
  FOR SELECT
  TO anon
  USING (
    is_active = true
    AND archived_at IS NULL
  );
