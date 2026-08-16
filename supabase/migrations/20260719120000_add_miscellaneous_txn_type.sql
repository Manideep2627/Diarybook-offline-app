-- Fix: "miscellaneous" was used in the Employees transaction form (frontend)
-- but was missing from the emp_txn_type enum in the database, so saving
-- a "Miscellaneous" transaction silently failed.
ALTER TYPE public.emp_txn_type ADD VALUE IF NOT EXISTS 'miscellaneous';
