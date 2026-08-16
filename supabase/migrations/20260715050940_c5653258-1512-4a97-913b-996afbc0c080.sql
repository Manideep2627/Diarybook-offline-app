CREATE TABLE public.milk_sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sale_date date NOT NULL DEFAULT current_date,
  quantity numeric(10,2) NOT NULL DEFAULT 0,
  amount numeric(12,2) NOT NULL DEFAULT 0,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.milk_sales TO authenticated;
GRANT ALL ON public.milk_sales TO service_role;
ALTER TABLE public.milk_sales ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners manage their milk sales" ON public.milk_sales FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE INDEX milk_sales_owner_date_idx ON public.milk_sales(owner_id, sale_date DESC);
CREATE TRIGGER milk_sales_set_updated_at BEFORE UPDATE ON public.milk_sales FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();