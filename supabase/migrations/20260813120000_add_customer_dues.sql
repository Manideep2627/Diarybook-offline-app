CREATE TABLE public.customer_dues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_id, customer_id)
);

CREATE INDEX idx_customer_dues_owner ON public.customer_dues(owner_id);
CREATE INDEX idx_customer_dues_customer ON public.customer_dues(customer_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_dues TO authenticated;
GRANT ALL ON public.customer_dues TO service_role;

ALTER TABLE public.customer_dues ENABLE ROW LEVEL SECURITY;

CREATE POLICY "own customer dues" ON public.customer_dues
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE TRIGGER trg_customer_dues_updated
  BEFORE UPDATE ON public.customer_dues
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
