// Business entity types mirrored between Postgres and IndexedDB.
// These match src/integrations/supabase/types.ts (Database["public"]["Tables"]) exactly.
// Every record carries offline-sync bookkeeping fields that are stripped
// before anything is sent to Supabase.

export type SyncStatus = "clean" | "dirty" | "deleted";

export interface SyncMeta {
  // Offline bookkeeping only — never sent to Postgres.
  _sync_status?: SyncStatus;
  _synced_at?: string | null;
}

export interface Customer extends SyncMeta {
  id: string;
  owner_id: string;
  name: string;
  phone: string | null;
  address: string | null;
  joining_date: string;
  milk_type: "cow" | "buffalo" | "mixed";
  price_per_liter: number;
  default_quantity: number;
  status: "active" | "inactive";
  created_at: string;
  updated_at: string;
}

export interface CustomerDue extends SyncMeta {
  id: string;
  owner_id: string;
  customer_id: string;
  amount: number;
  created_at: string;
  updated_at: string;
}

export interface DailyQuantity extends SyncMeta {
  id: string;
  owner_id: string;
  customer_id: string;
  entry_date: string;
  quantity: number;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface CustomerHoliday extends SyncMeta {
  id: string;
  owner_id: string;
  customer_id: string;
  holiday_date: string;
  note: string | null;
  created_at: string;
}

export interface Product extends SyncMeta {
  id: string;
  owner_id: string;
  name: string;
  price: number;
  unit: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProductSale extends SyncMeta {
  id: string;
  owner_id: string;
  customer_id: string;
  product_id: string;
  sale_date: string;
  quantity: number;
  unit_price: number;
  amount: number;
  note: string | null;
  created_at: string;
}

export interface MonthlyBill extends SyncMeta {
  id: string;
  owner_id: string;
  customer_id: string;
  bill_month: string;
  milk_liters: number;
  milk_days: number;
  milk_amount: number;
  product_amount: number;
  previous_due: number;
  paid_amount: number;
  total_amount: number;
  status: "paid" | "partial" | "pending";
  generated_at: string;
  updated_at: string;
  // Whether this bill's previous_due already includes its prior month's
  // unpaid remainder. Optional/absent on bills generated before this field
  // existed — treated as "not yet applied" so the next regenerate heals it
  // exactly once. See generate() in billing.tsx.
  carry_forward_applied?: boolean;
  // The portion of previous_due that came specifically from the prior
  // month's bill remaining (total_amount - paid_amount) at the time it was
  // last folded in — tracked separately from any other portion (e.g. a
  // manually-added Dues-page amount folded in directly), so that when an
  // earlier month's payment changes, only this portion needs recomputing;
  // the other portion is always previous_due - carried_forward_amount.
  // Optional/absent on bills that predate this tracking — see
  // cascadeCarryForward() in billing.tsx for the one-time backfill.
  carried_forward_amount?: number;
}

export interface Payment extends SyncMeta {
  id: string;
  owner_id: string;
  customer_id: string;
  bill_id: string | null;
  amount: number;
  payment_date: string;
  method: string;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface Supplier extends SyncMeta {
  id: string;
  owner_id: string;
  name: string;
  phone: string | null;
  address: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface MilkPurchase extends SyncMeta {
  id: string;
  owner_id: string;
  supplier_id: string;
  purchase_date: string;
  quantity: number;
  price_per_liter: number;
  total_amount: number;
  note: string | null;
  created_at: string;
}

export interface MilkSale extends SyncMeta {
  id: string;
  owner_id: string;
  sale_date: string;
  quantity: number;
  amount: number;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface Employee extends SyncMeta {
  id: string;
  owner_id: string;
  name: string;
  phone: string | null;
  address: string | null;
  joining_date: string;
  monthly_salary: number;
  status: "active" | "inactive";
  created_at: string;
  updated_at: string;
}

export interface EmployeeTransaction extends SyncMeta {
  id: string;
  owner_id: string;
  employee_id: string;
  txn_date: string;
  txn_type: "advance" | "expense" | "overtime" | "adjustment" | "miscellaneous";
  amount: number;
  remark: string;
  created_at: string;
}

export interface EmployeeLeave extends SyncMeta {
  id: string;
  owner_id: string;
  employee_id: string;
  leave_date: string;
  note: string | null;
  created_at: string;
}

export interface ExpenseCategory extends SyncMeta {
  id: string;
  owner_id: string;
  name: string;
  created_at: string;
}

export interface Expense extends SyncMeta {
  id: string;
  owner_id: string;
  category_id: string | null;
  expense_date: string;
  amount: number;
  remark: string | null;
  created_at: string;
}

// Singleton per owner — primary key is owner_id, not id, so it's handled
// separately from the generic id-keyed repo (see repositories.ts).
export interface BusinessSettings extends SyncMeta {
  owner_id: string;
  business_name: string;
  owner_name: string;
  phone: string | null;
  address: string | null;
  logo_url: string | null;
  default_selling_price: number;
  created_at: string;
  updated_at: string;
}

// All id-keyed entities that go through the generic repo/sync-queue.
// business_settings is deliberately excluded — it's a singleton keyed by owner_id.
export type EntityName =
  | "customers"
  | "daily_quantities"
  | "customer_holidays"
  | "products"
  | "product_sales"
  | "monthly_bills"
  | "payments"
  | "suppliers"
  | "milk_purchases"
  | "milk_sales"
  | "employees"
  | "employee_transactions"
  | "employee_leaves"
  | "expense_categories"
  | "expenses"
  | "customer_dues";

export const ALL_ENTITIES: EntityName[] = [
  "customers",
  "daily_quantities",
  "customer_holidays",
  "products",
  "product_sales",
  "monthly_bills",
  "payments",
  "suppliers",
  "milk_purchases",
  "milk_sales",
  "employees",
  "employee_transactions",
  "employee_leaves",
  "expense_categories",
  "expenses",
  "customer_dues",
];

export interface BaseRecord extends SyncMeta {
  id: string;
  owner_id: string;
  created_at?: string;
  updated_at?: string;
}

// Which timestamp field to trust for "who wins" conflict resolution.
// Several tables have no updated_at column at all (they're effectively
// append-only from the UI), so we fall back to created_at for those.
export const VERSION_FIELD: Record<EntityName, "updated_at" | "created_at"> = {
  customers: "updated_at",
  daily_quantities: "updated_at",
  customer_holidays: "created_at",
  products: "updated_at",
  product_sales: "created_at",
  monthly_bills: "updated_at",
  payments: "updated_at",
  suppliers: "updated_at",
  milk_purchases: "created_at",
  milk_sales: "updated_at",
  employees: "updated_at",
  employee_transactions: "created_at",
  employee_leaves: "created_at",
  expense_categories: "created_at",
  expenses: "created_at",
  customer_dues: "updated_at",
};

export interface SyncQueueItem {
  id: string; // op id
  entity: EntityName | "business_settings";
  record_id: string; // the entity's id, or owner_id for business_settings
  op: "create" | "update" | "delete";
  payload: Record<string, unknown>;
  created_at: string;
  retry_count: number;
  status: "pending" | "processing" | "failed";
  last_error: string | null;
}
