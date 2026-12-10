-- =============================================================================
-- Migration: add_product_purchase_price
-- Branch:    feature/inventory-management
-- Purpose:
--   Add nullable numeric(12,2) purchase_price to public.products for INR
--   cost-per-stock-unit tracking alongside existing selling price (products.price).
--   Existing products retain NULL purchase_price until configured by an admin
--   so missing prices are never silently treated as zero.
-- =============================================================================

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS purchase_price numeric(12,2);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'products_purchase_price_non_negative_check'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_purchase_price_non_negative_check
      CHECK (purchase_price IS NULL OR purchase_price >= 0);
  END IF;
END;
$$;

COMMENT ON COLUMN public.products.price IS
  'Selling price in INR per selected stock_unit.';

COMMENT ON COLUMN public.products.purchase_price IS
  'Purchase (cost) price in INR per selected stock_unit. Nullable until configured; used for current-cost stock valuation (not FIFO or weighted-average costing).';
