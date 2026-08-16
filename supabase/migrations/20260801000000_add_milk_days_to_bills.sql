-- Adds a real, persisted "milk days" count to monthly_bills instead of it
-- being re-derived ad hoc (and inconsistently) on different screens.
-- Backfills existing bills as best-effort: milk_liters / price-implied
-- daily quantity isn't recoverable exactly for old rows, so existing bills
-- get 0 here — click "Recalculate" on the Billing screen for any month you
-- want this filled in correctly for older bills. All NEWLY generated bills
-- from here on will have the correct value automatically.
ALTER TABLE public.monthly_bills
  ADD COLUMN IF NOT EXISTS milk_days INTEGER NOT NULL DEFAULT 0;
