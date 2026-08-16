// Local IndexedDB store via Dexie. Single source of truth for all UI reads.
// The app never reads from Supabase directly (except auth) — every screen
// reads through repositories.ts, which reads this local database.
import Dexie, { type Table } from "dexie";
import type {
  Customer,
  DailyQuantity,
  CustomerHoliday,
  Product,
  ProductSale,
  MonthlyBill,
  Payment,
  Supplier,
  MilkPurchase,
  MilkSale,
  Employee,
  EmployeeTransaction,
  EmployeeLeave,
  ExpenseCategory,
  Expense,
  BusinessSettings,
  SyncQueueItem,
  CustomerDue,
} from "./types";

class DairyDB extends Dexie {
  customers!: Table<Customer, string>;
  daily_quantities!: Table<DailyQuantity, string>;
  customer_holidays!: Table<CustomerHoliday, string>;
  products!: Table<Product, string>;
  product_sales!: Table<ProductSale, string>;
  monthly_bills!: Table<MonthlyBill, string>;
  payments!: Table<Payment, string>;
  suppliers!: Table<Supplier, string>;
  milk_purchases!: Table<MilkPurchase, string>;
  milk_sales!: Table<MilkSale, string>;
  employees!: Table<Employee, string>;
  employee_transactions!: Table<EmployeeTransaction, string>;
  employee_leaves!: Table<EmployeeLeave, string>;
  expense_categories!: Table<ExpenseCategory, string>;
  expenses!: Table<Expense, string>;
  customer_dues!: Table<CustomerDue, string>;
  // Keyed by owner_id (its real Postgres primary key), not id.
  business_settings!: Table<BusinessSettings, string>;
  sync_queue!: Table<SyncQueueItem, string>;
  meta!: Table<{ key: string; value: unknown }, string>;

  constructor() {
    super("dairybook");
    this.version(1).stores({
      customers: "id, owner_id, name, phone, status, updated_at, _sync_status",
      daily_quantities:
        "id, owner_id, customer_id, entry_date, [customer_id+entry_date], updated_at, _sync_status",
      customer_holidays:
        "id, owner_id, customer_id, holiday_date, [customer_id+holiday_date], _sync_status",
      products: "id, owner_id, name, is_active, _sync_status",
      product_sales: "id, owner_id, customer_id, product_id, sale_date, _sync_status",
      monthly_bills:
        "id, owner_id, customer_id, bill_month, [customer_id+bill_month], status, _sync_status",
      payments: "id, owner_id, customer_id, bill_id, payment_date, _sync_status",
      suppliers: "id, owner_id, name, phone, _sync_status",
      milk_purchases: "id, owner_id, supplier_id, purchase_date, _sync_status",
      milk_sales: "id, owner_id, sale_date, _sync_status",
      employees: "id, owner_id, name, status, _sync_status",
      employee_transactions: "id, owner_id, employee_id, txn_date, _sync_status",
      employee_leaves: "id, owner_id, employee_id, leave_date, _sync_status",
      expense_categories: "id, owner_id, name, _sync_status",
      expenses: "id, owner_id, category_id, expense_date, _sync_status",
      business_settings: "owner_id, _sync_status",
      sync_queue: "id, entity, record_id, status, created_at",
      meta: "key",
    });
    // v2: sync_queue gains a compound [entity+record_id] index so enqueue()
    // can find and coalesce a record's existing pending jobs in one lookup
    // instead of a full table scan. Everything else is unchanged.
    this.version(2).stores({
      sync_queue: "id, entity, record_id, status, created_at, [entity+record_id]",
    });
    // v3: customer_dues — one row per customer holding a manually-set
    // outstanding balance. [owner_id+customer_id] mirrors the Postgres
    // UNIQUE(owner_id, customer_id) constraint for fast per-customer lookup.
    this.version(3).stores({
      customer_dues: "id, owner_id, customer_id, [owner_id+customer_id], updated_at, _sync_status",
    });
  }
}

// Lazy singleton so SSR doesn't touch indexedDB.
let _db: DairyDB | null = null;
export function getDB(): DairyDB {
  if (!_db) _db = new DairyDB();
  return _db;
}

// Called on explicit sign-out only (never on a background/offline session
// hiccup) so a previous owner's raw business data doesn't sit readable in
// this device's IndexedDB — via browser devtools, say — after they've
// signed out on a shared device. The next sign-in's bootstrap does a full
// pullAll() for the new owner, so there's nothing to preserve here.
export async function clearLocalData(): Promise<void> {
  const db = getDB();
  await db.transaction("rw", db.tables, async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
  });
}

export const isBrowser = typeof window !== "undefined";
