// The single source of truth for monthly bill math. Every screen that shows
// a bill amount — the Billing list, Bill Details, the generated PDF, the
// WhatsApp message, and bill generation itself — must go through this
// function. Nothing else is allowed to re-derive milk days, litres, or
// charges on its own; that's exactly how the Billing screen, Bill Details,
// and the PDF ended up capable of showing different numbers for the same
// bill.
import { iterateMonthDates } from "./format";
import type { Customer, DailyQuantity, CustomerHoliday, ProductSale, MonthlyBill } from "./offline/types";

/**
 * Collapses possibly-duplicate monthly_bills rows for the same
 * (customer_id, bill_month) down to one — the most recently generated —
 * before any screen sums or displays them. The unique Dexie index (db.ts
 * v4) and upsertByKey now prevent new duplicates from being created, but
 * every screen that aggregates bills still runs this as a display-level
 * safety net: never trust that upstream data is clean, guarantee it again
 * at the point of use too.
 */
export function dedupeBills(bills: MonthlyBill[]): MonthlyBill[] {
  const byKey = new Map<string, MonthlyBill>();
  for (const b of bills) {
    const key = `${b.customer_id}|${b.bill_month}`;
    const prev = byKey.get(key);
    if (!prev || b.generated_at > prev.generated_at) byKey.set(key, b);
  }
  return [...byKey.values()];
}

/**
 * A bill generated in advance for a future month exists in the database
 * (so it can be viewed/edited ahead of time) but must not count toward any
 * "current outstanding" figure until its billing month actually arrives.
 * Every screen that shows a pending/outstanding total must filter through
 * this first, so there's one place that decides what "current" means
 * instead of each screen re-deciding it slightly differently.
 */
export function filterDueBills<T extends { bill_month: string }>(bills: T[], asOfMonthISO: string): T[] {
  return bills.filter((b) => b.bill_month <= asOfMonthISO);
}

export interface OutstandingBreakdown {
  previousDues: number;
  currentPending: number;
  totalOutstanding: number;
}

/**
 * The one correct way to compute "how much is still owed", for one
 * customer or across all of them, as of a given month. Bill generation is
 * compounding by design — a bill's total_amount already has the previous
 * month's remaining balance baked into it (see calculateMonthlyBill /
 * previous_due above) — so summing (total_amount - paid_amount) across
 * MULTIPLE bills for the same customer double-counts old debt: a
 * customer's July balance sits inside July's own row AND again inside
 * August's row, since August's total_amount already includes it. The only
 * correct figure is each customer's SINGLE most recent bill at or before
 * the given month — that one bill's remaining balance already is
 * everything they owe. Every screen showing a pending/outstanding total
 * (dashboard, customer list, customer ledger) must go through this.
 */
export function calculateOutstanding<
  T extends {
    customer_id: string;
    bill_month: string;
    total_amount: number | string;
    paid_amount: number | string;
    previous_due: number | string;
  },
>(bills: T[], asOfMonthISO: string): OutstandingBreakdown {
  const dueBills = filterDueBills(bills, asOfMonthISO);
  const latestByCustomer = new Map<string, T>();
  dueBills.forEach((b) => {
    const cur = latestByCustomer.get(b.customer_id);
    if (!cur || b.bill_month > cur.bill_month) latestByCustomer.set(b.customer_id, b);
  });

  let previousDues = 0;
  let currentPending = 0;

  latestByCustomer.forEach((b) => {
    const remaining = Math.max(0, Number(b.total_amount) - Number(b.paid_amount));
    if (remaining <= 0) return;
    if (b.bill_month === asOfMonthISO) {
      // This customer's latest bill IS the current month's — split its
      // remaining balance into the carried-forward portion (settled first,
      // oldest debt first) and this month's own new charges.
      const prevPortion = Math.min(Number(b.previous_due), remaining);
      previousDues += prevPortion;
      currentPending += remaining - prevPortion;
    } else {
      // No bill generated yet for the current month for this customer —
      // their whole remaining balance is a carried-forward previous due.
      previousDues += remaining;
    }
  });

  return {
    previousDues: Number(previousDues.toFixed(2)),
    currentPending: Number(currentPending.toFixed(2)),
    totalOutstanding: Number((previousDues + currentPending).toFixed(2)),
  };
}

export interface BillCalcResult {
  milkDays: number;
  totalLitres: number;
  milkCharges: number;
  productCharges: number;
  previousDue: number;
  subtotal: number;
  totalDue: number;
  paidAmount: number;
  remainingDue: number;
  status: "paid" | "partial" | "pending";
}

/**
 * Collapses possibly-duplicate rows for the same date down to exactly one,
 * so a display bug or a not-yet-cleaned-up duplicate can never double-count
 * a day. For daily quantities, the most recently updated row wins (matches
 * the same "latest edit wins" rule used everywhere else in the app).
 */
export function dedupeByDate<T>(
  rows: T[],
  dateField: keyof T,
  tiebreakField?: keyof T,
): T[] {
  const byDate = new Map<string, T>();
  for (const row of rows) {
    const date = row[dateField] as unknown as string;
    const prev = byDate.get(date);
    if (!prev) {
      byDate.set(date, row);
    } else if (tiebreakField) {
      const prevV = (prev[tiebreakField] as unknown as string) ?? "";
      const curV = (row[tiebreakField] as unknown as string) ?? "";
      if (curV > prevV) byDate.set(date, row);
    }
  }
  return [...byDate.values()];
}

export interface BillCalcInput {
  customer: Pick<Customer, "id" | "default_quantity" | "price_per_liter" | "joining_date">;
  monthISO: string; // first day of the billing month, e.g. "2026-07-01"
  dailyQuantities: DailyQuantity[]; // this customer's rows — any month, will be filtered/deduped here
  holidays: CustomerHoliday[]; // this customer's rows — any month, will be filtered/deduped here
  productSales: ProductSale[]; // this customer's rows — any month, will be filtered here
  previousDue: number;
  paidAmount: number;
}

export function calculateMonthlyBill(input: BillCalcInput): BillCalcResult {
  const { customer, monthISO, previousDue, paidAmount } = input;
  const dates = iterateMonthDates(monthISO);
  const first = dates[0];
  const last = dates[dates.length - 1];

  // Defensive dedupe + month-scoping right here, so it doesn't matter
  // whether the caller already filtered/deduped — this function is the
  // one place that's allowed to decide what counts.
  const dq = dedupeByDate(
    input.dailyQuantities.filter((r) => r.entry_date >= first && r.entry_date <= last),
    "entry_date",
    "updated_at",
  );
  const hols = dedupeByDate(
    input.holidays.filter((r) => r.holiday_date >= first && r.holiday_date <= last),
    "holiday_date",
  );
  const dqByDate = new Map(dq.map((r) => [r.entry_date, Number(r.quantity)]));
  const holidaySet = new Set(hols.map((r) => r.holiday_date));

  // A customer is never billed for days before they joined.
  const effectiveStart = customer.joining_date && customer.joining_date > first ? customer.joining_date : first;

  let milkDays = 0;
  let totalLitres = 0;

  if (effectiveStart <= last) {
    // Every calendar date in the month is evaluated exactly once, in this
    // exact priority order:
    //   1. before the customer's effective start date → excluded entirely
    //   2. a holiday → never a milk day, contributes 0, regardless of any
    //      quantity record that might also exist for that date
    //   3. an explicit quantity record for that date → use it. A record
    //      of exactly 0 is a real "no milk that day" entry, not a milk day.
    //   4. no record at all → fall back to the customer's default quantity
    for (const d of dates) {
      if (d < effectiveStart) continue;
      if (holidaySet.has(d)) continue;
      const recorded = dqByDate.get(d);
      const qty = recorded !== undefined ? recorded : Number(customer.default_quantity);
      if (qty > 0) {
        milkDays += 1;
        totalLitres += qty;
      }
    }
  }

  const milkCharges = Number((totalLitres * Number(customer.price_per_liter)).toFixed(2));
  const productCharges = Number(
    input.productSales
      .filter((s) => s.sale_date >= first && s.sale_date <= last)
      .reduce((sum, s) => sum + Number(s.amount), 0)
      .toFixed(2),
  );
  const subtotal = Number((milkCharges + productCharges).toFixed(2));
  const totalDue = Number((subtotal + Number(previousDue)).toFixed(2));
  const remainingDue = Number((totalDue - Number(paidAmount)).toFixed(2));
  const status: "paid" | "partial" | "pending" =
    Number(paidAmount) >= totalDue ? "paid" : Number(paidAmount) > 0 ? "partial" : "pending";

  return {
    milkDays,
    totalLitres: Number(totalLitres.toFixed(2)),
    milkCharges,
    productCharges,
    previousDue: Number(Number(previousDue).toFixed(2)),
    subtotal,
    totalDue,
    paidAmount: Number(Number(paidAmount).toFixed(2)),
    remainingDue,
    status,
  };
}
