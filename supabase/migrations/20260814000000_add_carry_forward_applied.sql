-- Tracks whether a bill has already had its prior-month unpaid remainder
-- folded into previous_due, so "Generate bills" can safely be clicked
-- repeatedly without re-adding the same carry-forward every time.
-- Defaults to false, which correctly means every bill generated BEFORE this
-- column existed is treated as "not yet healed" — the next click of
-- "Generate bills" will fold in each customer's real prior-month remainder
-- exactly once, then flip this to true.
ALTER TABLE public.monthly_bills
  ADD COLUMN IF NOT EXISTS carry_forward_applied BOOLEAN NOT NULL DEFAULT false;
