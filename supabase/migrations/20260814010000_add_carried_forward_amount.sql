-- Tracks specifically the portion of previous_due that came from the prior
-- month's bill remaining balance, separate from any other portion (e.g. a
-- manually-added Dues-page amount folded in directly). This lets a payment
-- against an earlier month's bill trigger a live recalculation of every
-- later month's previous_due, without disturbing unrelated Dues amounts
-- that were folded into the same field.
-- Defaults to NULL, which cascadeCarryForward() in billing.tsx treats as
-- "not yet tracked" and backfills with a conservative best-effort estimate
-- the first time it touches an older bill.
ALTER TABLE public.monthly_bills
  ADD COLUMN IF NOT EXISTS carried_forward_amount NUMERIC(12,2);
