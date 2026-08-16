# Dairy Management ERP — Build Plan

A mobile-first PWA for a single dairy business owner, with Supabase email/password auth, customer/employee/supplier/expense management, milk purchase & trading reports, monthly billing with carry-forward dues, and PDF/WhatsApp export.

## Scope & Assumptions
- Single owner account model. All data is scoped to `auth.uid()` via RLS (owner_id column on every table). This future-proofs multi-tenant while satisfying "single owner" today.
- Currency: INR (₹). Locale: en-IN.
- No employee/customer login. No roles table needed.
- PWA: installable + offline shell (network-first for HTML, cache-first for hashed assets). Registration guarded per Lovable PWA rules.

## Phase 1 — Foundation
1. Enable Lovable Cloud (Supabase).
2. Design system in `src/styles.css` — warm dairy palette (cream/green/brown accents), oklch tokens, mobile-first spacing, dark mode.
3. Root head metadata + PWA manifest + icons + robots/sitemap.
4. Auth: `/auth` (login+register tabs), `/reset-password`, `/forgot-password`. Managed `_authenticated` layout gates the app.

## Phase 2 — Database (single migration)
Tables (all with `owner_id uuid → auth.users`, RLS `owner_id = auth.uid()`):
- `business_settings` (name, owner_name, logo_url, address, phone)
- `customers` (name, phone, address, milk_type, default_quantity, price_per_liter, joining_date, status)
- `customer_holidays` (customer_id, date) UNIQUE(customer_id,date)
- `daily_quantities` (customer_id, date, quantity) UNIQUE(customer_id,date)
- `products` (name, price, unit)
- `customer_product_sales` (customer_id, product_id, date, quantity, amount)
- `monthly_bills` (customer_id, month, milk_amount, product_amount, previous_due, total, paid, status)
- `payments` (customer_id, bill_id nullable, date, amount, method, note)
- `employees` (name, phone, address, joining_date, monthly_salary, status)
- `employee_leaves` (employee_id, date) UNIQUE(employee_id,date)
- `employee_transactions` (employee_id, date, type[advance|expense|overtime|adjustment], amount, remark NOT NULL)
- `expense_categories` (name)
- `expenses` (date, category_id, amount, remark)
- `suppliers` (name, phone, address, notes)
- `milk_purchases` (date, supplier_id, quantity, price_per_liter, total_amount)

Indexes on (owner_id, date), foreign keys with cascade. Public GRANTs per rules. Trigger to auto-create `business_settings` row on signup.

## Phase 3 — App Shell & Navigation
- Responsive layout: bottom tab bar on mobile, sidebar on desktop (shadcn Sidebar).
- Sections: Dashboard, Customers, Delivery (daily qty + holidays), Billing, Products, Employees, Suppliers, Purchases, Expenses, Reports, Settings.

## Phase 4 — Modules
Each module = list + form dialog + detail/ledger view.
1. **Customers** — CRUD, search, ledger (deliveries+products+payments), payment history, outstanding amount.
2. **Customer Holidays** — calendar (shadcn Calendar), single/multi/range select.
3. **Daily Quantity** — date picker + customer grid; upsert with (customer_id,date) unique; resolves holiday → 0, else daily → else default.
4. **Products** — CRUD; attach to customer with date/qty.
5. **Monthly Billing** — compute per customer per month: milk (sum of resolved qty × price) + products + previous due − paid. PDF via jsPDF; WhatsApp share via `wa.me` deep link with pre-filled text; print via `window.print()`.
6. **Employees** + Leaves calendar + Transactions (remark required) + auto salary calc.
7. **Suppliers** + **Milk Purchases** CRUD.
8. **Expenses** + Categories; daily/monthly/category reports.
9. **Reports** — daily & monthly aggregates; milk trading report kept separate from branch expenses.
10. **Settings** — business info, logo upload (Supabase storage), dark mode toggle, backup (JSON export), restore (JSON import), sign out.

## Phase 5 — Dashboard
Server functions aggregate today/month figures. Recharts for the 4 charts.

## Phase 6 — PWA
`vite-plugin-pwa` with guarded registration wrapper. Manifest + icons. NetworkFirst for HTML, CacheFirst for hashed assets.

## Technical Notes
- Reads via `createServerFn` + TanStack Query (`ensureQueryData` + `useSuspenseQuery`).
- Mutations via `useServerFn` + `useMutation` + `invalidateQueries`.
- All server fns use `requireSupabaseAuth`; RLS enforces owner scoping.
- Forms: React Hook Form + Zod.
- PDFs: `jspdf` + `jspdf-autotable` (Worker-safe, client-side).
- Charts: `recharts` (already common in shadcn stack).

## Deliverables
Production-ready code, no placeholders, no fake auth, complete schema with migrations, mobile-optimized UI, PWA installable.

---

Given the scope (15+ tables, 10+ modules, PDF/PWA/charts), this is a very large build. I'll proceed in this order and ship a working app end-to-end. Approve to start.
