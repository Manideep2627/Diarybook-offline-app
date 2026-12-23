# DairyBook

An offline-first dairy management app for a small dairy business. It covers the daily work of running a milk round: customers and their daily delivery quantities, products sold alongside milk, monthly billing with carried-forward dues, payments, employees and their salary transactions, suppliers and milk purchases, branch expenses, and reports.

It is a single-owner app: each account only ever sees its own data, enforced by row-level security in Postgres.

## What it does

- **Dashboard** — today's and this month's revenue, expenses and profit, pending payments, previous dues, and customer and employee counts.
- **Customers** — add, edit and delete customers, search them, and open a per-customer ledger of deliveries, product sales and payments.
- **Delivery** — set the milk quantity for each customer for a given date, mark holidays, or fall back to the customer's default quantity.
- **Billing** — generate monthly bills per customer (milk + products + previous due − paid), record payments, recalculate a bill, download it as a PDF, and share the bill text over WhatsApp.
- **Dues** — track carried-forward dues per customer per month.
- **Products** — a product catalogue and customer product sales.
- **Employees** — employee records, a leave calendar, and salary transactions (advance, expense, overtime, adjustment).
- **Suppliers and milk trading** — suppliers, milk purchases and milk sales.
- **Expenses** — branch expenses by category.
- **Reports** — daily, monthly and milk-trading views.
- **Settings** — business details, dark mode, JSON backup download, a manual sync button and sign out.

## Offline first

- Every screen reads and writes through IndexedDB (Dexie), not directly against Supabase. `src/lib/offline/db.ts` is the local store and `repositories.ts` is the only write path the UI uses.
- Writes go into a persistent sync queue (`sync-queue.ts`) and are replayed against Supabase when the device is online (`sync-engine.ts`). Records use client-generated UUIDs, so replaying a queued write does not create duplicates.
- The signed-in session is read from local storage instead of being revalidated over the network, so the app opens without a connection.
- A service worker (`public/sw.js`) precaches the built app from a manifest generated at build time, so a single online load is enough to open every screen offline. Business data stays in IndexedDB, separate from the service worker cache.

## Stack

- React 19 and TypeScript, TanStack Start and TanStack Router, TanStack Query
- Vite 8, Tailwind CSS 4, shadcn/ui components on Radix primitives
- Supabase for auth and Postgres (row-level security on every table, `owner_id = auth.uid()`)
- Dexie over IndexedDB for local storage
- Capacitor 8 for the Android and iOS builds
- jsPDF and jspdf-autotable for bill PDFs, Recharts for charts, React Hook Form and Zod for forms

## Running it locally

1. `npm install`
2. Create a `.env` file in the project root with your own Supabase project's values:

   ```
   VITE_SUPABASE_URL=...
   VITE_SUPABASE_PUBLISHABLE_KEY=...
   VITE_SUPABASE_PROJECT_ID=...
   SUPABASE_URL=...
   SUPABASE_PUBLISHABLE_KEY=...
   ```

   The `VITE_` ones are used by the browser client, the other two by the server-side client.
3. Apply the SQL in `supabase/migrations` to that Supabase project.
4. `npm run dev`

## Building

- `npm run build` — Vite build, then two post-build scripts: `generate-static-shell.mjs` writes a static `index.html` into `.output/public` (the native shell has no server to render it), and `generate-sw-manifest.mjs` writes the service-worker precache manifest.
- `npm run preview` — serves the real `.output/public` build as plain static files, the same way `netlify.toml` publishes it.
- Android: `npx cap sync android`, then build in `android/` with `./gradlew assembleDebug`. `.github/workflows/android-apk.yml` builds a debug APK on every push to `main` and uploads it as an artifact.
- iOS: `npx cap sync ios`, then `pod install` in `ios/App`. `codemagic.yaml` holds the ad-hoc IPA build.

## Layout

```
src/routes              screens: auth, dashboard, customers, delivery, billing,
                        dues, products, employees, suppliers, purchases,
                        expenses, reports, settings
src/lib/offline         IndexedDB store, repositories, sync queue, sync engine
src/integrations/supabase  Supabase client and generated database types
src/components          app shell and UI primitives
scripts                 post-build scripts and the static preview server
supabase/migrations     database schema
android/, ios/          Capacitor native projects
```

## Status

Work in progress. There are no automated tests yet, and the native projects are Capacitor scaffolding with the app's own icons and splash screens.
