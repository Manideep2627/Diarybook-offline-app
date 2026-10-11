import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PageHeader, PageContent } from "@/components/page-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { formatINR, monthKey, monthLabel, iterateMonthDates, todayISO, toLocalISO } from "@/lib/format";
import { calculateMonthlyBill, dedupeByDate, dedupeBills } from "@/lib/billing-engine";
import { invalidateAllAppData } from "@/lib/query-invalidation";
import { useOfflineList } from "@/hooks/useOfflineList";
import { useBusinessSettings } from "@/hooks/useBusinessSettings";
import { repo, getOwnerId } from "@/lib/offline/repositories";
import { getDB } from "@/lib/offline/db";
import { pullAll } from "@/lib/offline/sync-engine";
import type {
  Customer, MonthlyBill, DailyQuantity, CustomerHoliday, ProductSale, Payment, Product, CustomerDue,
} from "@/lib/offline/types";
import { FileText, Send, Printer, IndianRupee, Eye, Search, Trash2 } from "lucide-react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

const customers_repo = repo<Customer>("customers");
const bills_repo = repo<MonthlyBill>("monthly_bills");
const payments_repo = repo<Payment>("payments");
const dues_repo = repo<CustomerDue>("customer_dues");

function toLastOfMonth(iso: string) {
  const [y, m] = iso.split("-").map(Number);
  return toLocalISO(new Date(y, m, 0));
}

export const Route = createFileRoute("/_authenticated/billing")({
  component: BillingPage,
});

function BillingPage() {
  const qc = useQueryClient();
  const [month, setMonth] = useState(monthKey(new Date()).slice(0, 7));
  const monthISO = month + "-01";
  const [payOpen, setPayOpen] = useState<MonthlyBill | null>(null);
  const [detailsOpen, setDetailsOpen] = useState<MonthlyBill | null>(null);
  const [search, setSearch] = useState("");
  const [printData, setPrintData] = useState<{ bill: MonthlyBill; details: any } | null>(null);

  // A device that opens Billing before it's pulled another device's
  // already-generated bills for this month would otherwise see "no bills
  // yet" and offer to generate them — creating a second, different bill
  // for the same customer+month that Supabase's UNIQUE(customer_id,
  // bill_month) constraint then rejects, with the new device's own
  // paid_amount=0 stuck showing locally instead of the real, already-
  // recorded payment. Pulling fresh the moment this page opens (if
  // online) closes that window.
  useEffect(() => {
    if (!navigator.onLine) return;
    let cancelled = false;
    (async () => {
      const ownerId = await getOwnerId();
      if (!ownerId || cancelled) return;
      await pullAll(ownerId).catch(() => {});
      if (!cancelled) qc.invalidateQueries();
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { data: customersAll = [] } = useOfflineList<Customer>("customers");
  const customers = useMemo(() => [...customersAll].sort((a, b) => a.name.localeCompare(b.name)), [customersAll]);
  const activeCustomerIds = useMemo(() => new Set(customersAll.map((c) => c.id)), [customersAll]);
  const { data: billsAll = [] } = useOfflineList<MonthlyBill>("monthly_bills");
  const bills = useMemo(
    // A bill whose customer was deleted stays in the database as a
    // historical record (never destroyed), but must not keep contributing
    // to current totals — nothing previously excluded it, so a deleted
    // customer's already-generated bill inflated this page's totals
    // forever, even after clicking "Generate bills" again.
    () => dedupeBills(billsAll.filter((b) => b.bill_month === monthISO && activeCustomerIds.has(b.customer_id))),
    [billsAll, monthISO, activeCustomerIds],
  );
  const { data: business } = useBusinessSettings();
  const { data: allDailyQty = [] } = useOfflineList<DailyQuantity>("daily_quantities");
  const { data: allHolidays = [] } = useOfflineList<CustomerHoliday>("customer_holidays");
  const { data: allProductSales = [] } = useOfflineList<ProductSale>("product_sales");

  const generate = useMutation({
    mutationFn: async () => {
      // Defense-in-depth beyond the page-mount pull above: make sure this
      // device has the true latest state before deciding create-vs-update
      // for each customer, in case Generate is clicked before that pull
      // finishes (e.g. right as the page loads, or right after coming
      // back online).
      if (navigator.onLine) {
        const ownerId = await getOwnerId();
        if (ownerId) await pullAll(ownerId).catch(() => {});
      }
      // previous_due for each customer = the remaining balance (total - paid)
      // of their single most recent PRIOR bill — never summed across every
      // past bill, because each bill's total_amount already carries forward
      // everything owed before it. Summing across all prior bills was
      // double- (and triple-, and quadruple-) counting old dues every time
      // "Generate bills" ran for a new month.
      const allBillsFresh = (await getDB().monthly_bills.toArray()).filter((b) => b._sync_status !== "deleted");
      const mostRecentPriorByCustomer = new Map<string, MonthlyBill>();
      allBillsFresh
        .filter((b) => b.bill_month < monthISO)
        .forEach((b) => {
          const cur = mostRecentPriorByCustomer.get(b.customer_id);
          if (!cur || b.bill_month > cur.bill_month) mostRecentPriorByCustomer.set(b.customer_id, b);
        });
      const prevMap: Record<string, number> = {};
      mostRecentPriorByCustomer.forEach((b, customerId) => {
        prevMap[customerId] = Number(b.total_amount) - Number(b.paid_amount);
      });

      // Manual dues (customer_dues) are a separate, owner-maintained running
      // balance — e.g. an old pre-software due, or anything the owner wants
      // to add outside the normal bill cycle. previous_due for each customer
      // is the prior bill's remaining balance PLUS whatever is currently
      // sitting in their customer_dues row.
      //
      // A manual due is folded in ONCE: the first time a bill is generated
      // for a customer with a nonzero customer_dues amount, that amount is
      // added into previous_due and the customer_dues row is immediately
      // zeroed out below (see "fold manual due in exactly once"). From then
      // on, every later month's bill total already carries that amount
      // forward on its own via priorBillRemaining, so it must NOT be added
      // again from customer_dues — that was double-counting the same due
      // every month it stayed nonzero. existingManualPortion (below) is what
      // preserves the already-folded amount across regenerates even after
      // customer_dues reads 0.
      const dueOwnerId = await getOwnerId();
      const allDues = dueOwnerId
        ? (await getDB().customer_dues.where("owner_id").equals(dueOwnerId).toArray()).filter(
            (d) => d._sync_status !== "deleted",
          )
        : [];
      const manualDueByCustomer = new Map<string, number>();
      const dueRowByCustomer = new Map<string, CustomerDue>();
      allDues.forEach((d: CustomerDue) => {
        manualDueByCustomer.set(d.customer_id, Number(d.amount));
        dueRowByCustomer.set(d.customer_id, d);
      });

      for (const c of customers) {
        // Bills are additive to the customer's ledger, but paid_amount is
        // real money already collected — preserve it across a regenerate
        // instead of resetting to 0.
        const existing = allBillsFresh.find((b) => b.customer_id === c.id && b.bill_month === monthISO);
        const paidSoFar = existing ? Number(existing.paid_amount) : 0;

        const priorBillRemaining = prevMap[c.id] ?? 0;
        const manualDueNow = manualDueByCustomer.get(c.id) ?? 0;
        // A manual due can already be folded into this bill's previous_due
        // from an earlier "Generate bills" click, or from the Dues page
        // absorbing it directly into an already-generated current-month
        // bill — either way, customer_dues may already read 0 by the time
        // we get here. Whatever's sitting in the existing bill's
        // previous_due beyond what the prior month's bill alone explains is
        // that already-folded manual due, and it must not be dropped just
        // because customer_dues no longer shows it — only settling it via
        // Record Payment should ever bring a bill's total back down.
        const existingManualPortion = existing
          ? Math.max(0, Number(existing.previous_due) - priorBillRemaining)
          : 0;
        const manualDue = Math.max(manualDueNow, existingManualPortion);
        const previousDue = priorBillRemaining + manualDue;

        const result = calculateMonthlyBill({
          customer: c,
          monthISO,
          dailyQuantities: allDailyQty.filter((r) => r.customer_id === c.id),
          holidays: allHolidays.filter((r) => r.customer_id === c.id),
          productSales: allProductSales.filter((r) => r.customer_id === c.id),
          previousDue,
          paidAmount: paidSoFar,
        });

        // Re-check the CURRENT row right before deciding create vs. update —
        // this is what makes clicking "Generate bills" any number of times
        // always converge on exactly one bill per customer per month.
        const payload = {
          customer_id: c.id,
          bill_month: monthISO,
          milk_liters: result.totalLitres,
          milk_days: result.milkDays,
          milk_amount: result.milkCharges,
          product_amount: result.productCharges,
          previous_due: result.previousDue,
          total_amount: result.totalDue,
          paid_amount: result.paidAmount,
          status: result.status,
          generated_at: new Date().toISOString(),
        };
        if (existing) {
          await bills_repo.update(existing.id, payload);
        } else {
          await bills_repo.create(payload);
        }

        // Fold manual due in exactly once: as soon as it's been added into
        // this bill's previous_due, zero it out so "Generate bills" never
        // adds the same manual due again for a future month.
        if (manualDueNow > 0) {
          const dueRow = dueRowByCustomer.get(c.id)!;
          await dues_repo.update(dueRow.id, { amount: 0 });
        }
      }
    },
    onSuccess: () => { toast.success("Bills generated"); invalidateAllAppData(qc); },
    onError: (e: any) => toast.error(e.message),
  });

  const delBill = useMutation({
    mutationFn: async (id: string) => { await bills_repo.remove(id); },
    onSuccess: () => { toast.success("Bill deleted"); invalidateAllAppData(qc); },
    onError: (e: any) => toast.error(e.message),
  });

  // Recalculates and updates a single customer's bill in place — for when
  // one customer's daily-quantity entries changed after "Generate bills"
  // was already run, without needing to regenerate the whole month.
  const recalcOne = useMutation({
    mutationFn: async (bill: MonthlyBill) => {
      const c = custMap.get(bill.customer_id);
      if (!c) throw new Error("Customer not found");
      const allBillsFresh = (await getDB().monthly_bills.toArray()).filter((b) => b._sync_status !== "deleted");
      // Same fix as "Generate bills": only the single most recent PRIOR bill's
      // remaining balance counts as previous_due — never a sum across every
      // past bill, since each one already carries forward everything before it.
      const priorBills = allBillsFresh.filter((b) => b.customer_id === c.id && b.bill_month < bill.bill_month);
      const mostRecentPrior = priorBills.reduce<MonthlyBill | null>(
        (latest, b) => (!latest || b.bill_month > latest.bill_month ? b : latest),
        null,
      );
      const priorBillRemaining = mostRecentPrior
        ? Number(mostRecentPrior.total_amount) - Number(mostRecentPrior.paid_amount)
        : 0;

      // Same manual-dues rule as "Generate bills": a nonzero customer_dues
      // amount is folded into previous_due once, then zeroed out below so it
      // never gets re-added on a later month. If it was already folded in
      // earlier (from a prior recalc, or from the Dues page absorbing it
      // directly) and customer_dues now reads 0, it must not be dropped —
      // `bill` here is always the existing row being recalculated, so use
      // its own previous_due as the floor for the manual portion.
      const dueOwnerId = await getOwnerId();
      const dueRow = dueOwnerId
        ? await getDB()
            .customer_dues.where("owner_id")
            .equals(dueOwnerId)
            .and((d) => d.customer_id === c.id && d._sync_status !== "deleted")
            .first()
        : undefined;
      const manualDueNow = dueRow ? Number(dueRow.amount) : 0;
      const existingManualPortion = Math.max(0, Number(bill.previous_due) - priorBillRemaining);
      const manualDue = Math.max(manualDueNow, existingManualPortion);
      const prevDue = priorBillRemaining + manualDue;

      const result = calculateMonthlyBill({
        customer: c,
        monthISO: bill.bill_month,
        dailyQuantities: allDailyQty.filter((r) => r.customer_id === c.id),
        holidays: allHolidays.filter((r) => r.customer_id === c.id),
        productSales: allProductSales.filter((r) => r.customer_id === c.id),
        previousDue: prevDue,
        paidAmount: Number(bill.paid_amount),
      });

      // `bill` here is already the existing row being recalculated, so this
      // is always an update — there's nothing to create.
      await bills_repo.update(bill.id, {
        milk_liters: result.totalLitres,
        milk_days: result.milkDays,
        milk_amount: result.milkCharges,
        product_amount: result.productCharges,
        previous_due: result.previousDue,
        total_amount: result.totalDue,
        paid_amount: result.paidAmount,
        status: result.status,
        generated_at: new Date().toISOString(),
      });

      // Fold manual due in exactly once — same as "Generate bills".
      if (manualDueNow > 0 && dueRow) {
        await dues_repo.update(dueRow.id, { amount: 0 });
      }
    },
    onSuccess: () => { toast.success("Bill recalculated"); invalidateAllAppData(qc); },
    onError: (e: any) => toast.error(e.message),
  });

  const custMap = new Map(customers.map((c) => [c.id, c]));

  async function loadBillDetails(bill: MonthlyBill) {
    const monthISO = bill.bill_month;
    const first = monthISO;
    const last = toLastOfMonth(monthISO);
    const db = getDB();
    const [dqAll, hAll, psAll, payAll, productsAll] = await Promise.all([
      db.daily_quantities.where("customer_id").equals(bill.customer_id).toArray(),
      db.customer_holidays.where("customer_id").equals(bill.customer_id).toArray(),
      db.product_sales.where("customer_id").equals(bill.customer_id).toArray(),
      db.payments.where("bill_id").equals(bill.id).toArray(),
      db.products.toArray(),
    ]);
    const productById: Record<string, Product> = {};
    (productsAll as Product[]).forEach((p) => { productById[p.id] = p; });

    const dq = dedupeByDate(
      (dqAll as DailyQuantity[]).filter((r) => r._sync_status !== "deleted" && r.entry_date >= first && r.entry_date <= last),
      "entry_date",
      "updated_at",
    ).sort((a, b) => a.entry_date.localeCompare(b.entry_date));
    const hols = dedupeByDate(
      (hAll as CustomerHoliday[]).filter((r) => r._sync_status !== "deleted" && r.holiday_date >= first && r.holiday_date <= last),
      "holiday_date",
    ).sort((a, b) => a.holiday_date.localeCompare(b.holiday_date));
    const prods = (psAll as ProductSale[])
      .filter((r) => r._sync_status !== "deleted" && r.sale_date >= first && r.sale_date <= last)
      .sort((a, b) => a.sale_date.localeCompare(b.sale_date))
      .map((p) => ({ ...p, products: { name: productById[p.product_id]?.name, unit: productById[p.product_id]?.unit } }));
    const pays = (payAll as Payment[])
      .filter((r) => r._sync_status !== "deleted")
      .sort((a, b) => a.payment_date.localeCompare(b.payment_date));
    return { dq, hols, prods, pays };
  }

  async function downloadPDF(bill: any) {
    const c = custMap.get(bill.customer_id);
    const { dq, hols, prods, pays } = await loadBillDetails(bill);
    const defaultQ = Number(c?.default_quantity ?? 0);
    const extraEntries = (dq as any[]).filter((r) => Number(r.quantity) > defaultQ);
    const reducedEntries = (dq as any[]).filter((r) => Number(r.quantity) < defaultQ);
    const remaining = Number(bill.total_amount) - Number(bill.paid_amount);

    const doc = new jsPDF();
    doc.setFontSize(18); doc.text(business?.business_name || "Dairy Bill", 14, 20);
    doc.setFontSize(10);
    let y = 27;
    if (business?.address) { doc.text(business.address, 14, y); y += 5; }
    if (business?.phone) { doc.text("Phone: " + business.phone, 14, y); y += 5; }
    doc.setFontSize(12);
    y += 4;
    doc.text(`Bill for: ${c?.name}${c?.phone ? " (" + c.phone + ")" : ""}`, 14, y); y += 6;
    doc.text(`Month: ${monthLabel(bill.bill_month)}`, 14, y); y += 6;
    doc.text(`Default: ${defaultQ} L/day @ ₹${Number(c?.price_per_liter ?? 0)}/L`, 14, y); y += 4;

    autoTable(doc, {
      startY: y + 2,
      head: [["Description", "Amount"]],
      body: [
        [`Milk charges (${Number(bill.milk_liters).toFixed(2)} L, ${Number(bill.milk_days ?? 0)} days)`, formatINR(bill.milk_amount)],
        ["Additional products", formatINR(bill.product_amount)],
        ["Previous due", formatINR(bill.previous_due)],
        [{ content: "Total payable", styles: { fontStyle: "bold" } }, { content: formatINR(bill.total_amount), styles: { fontStyle: "bold" } }],
        ["Amount paid", formatINR(bill.paid_amount)],
        [{ content: "Remaining due", styles: { fontStyle: "bold" } }, { content: formatINR(remaining), styles: { fontStyle: "bold" } }],
      ],
    });

    // Owner's fixed PhonePe payment details, shown right after the amount
    // due so customers can verify the payee name before paying.
    autoTable(doc, {
      head: [["PAYMENT DETAILS", ""]],
      body: [
        ["PhonePe", "6281785378"],
        ["Name", "Gopalam Suneetha"],
      ],
    });

    if (hols.length) {
      autoTable(doc, {
        head: [[`Holidays (${hols.length} days — 0 L)`]],
        body: (hols as any[]).map((h) => [h.holiday_date]),
      });
    }
    if (extraEntries.length) {
      autoTable(doc, {
        head: [["Extra milk (above default)", "Quantity"]],
        body: extraEntries.map((r) => [r.entry_date, `${Number(r.quantity)} L`]),
      });
    }
    if (reducedEntries.length) {
      autoTable(doc, {
        head: [["Reduced quantity", "Quantity"]],
        body: reducedEntries.map((r) => [r.entry_date, `${Number(r.quantity)} L`]),
      });
    }
    if (prods.length) {
      autoTable(doc, {
        head: [["Date", "Product", "Qty", "Rate", "Amount"]],
        body: (prods as any[]).map((p) => [p.sale_date, p.products?.name ?? "", `${Number(p.quantity)} ${p.products?.unit ?? ""}`, formatINR(p.unit_price), formatINR(p.amount)]),
      });
    }
    if (pays.length) {
      autoTable(doc, {
        head: [["Payment date", "Method", "Amount"]],
        body: (pays as any[]).map((p) => [p.payment_date, p.method, formatINR(p.amount)]),
      });
    }
    doc.save(`bill-${(c?.name || "customer").replace(/\s+/g, "_")}-${bill.bill_month}.pdf`);
  }

  async function whatsapp(bill: any) {
    const c = custMap.get(bill.customer_id);
    const { dq, hols, prods } = await loadBillDetails(bill);
    const defaultQ = Number(c?.default_quantity ?? 0);
    const extraEntries = (dq as any[]).filter((r) => Number(r.quantity) > defaultQ);
    const reducedEntries = (dq as any[]).filter((r) => Number(r.quantity) < defaultQ);
    const remaining = Number(bill.total_amount) - Number(bill.paid_amount);

    const lines: string[] = [];
    lines.push(`*${business?.business_name || "Dairy"}*`);
    lines.push(`Bill for *${c?.name}* — ${monthLabel(bill.bill_month)}`);
    lines.push(`Default: ${defaultQ} L/day @ ₹${Number(c?.price_per_liter ?? 0)}/L`);
    lines.push("");
    lines.push(`🥛 Milk (${Number(bill.milk_liters).toFixed(2)} L, ${Number(bill.milk_days ?? 0)} days): ${formatINR(bill.milk_amount)}`);
    if (hols.length) {
      lines.push(`🔴 Holidays (${hols.length}): ${(hols as any[]).map((h) => h.holiday_date.slice(8)).join(", ")}`);
    }
    if (extraEntries.length) {
      lines.push(`➕ Extra milk:`);
      extraEntries.forEach((r) => lines.push(`   • ${r.entry_date}: ${Number(r.quantity)} L`));
    }
    if (reducedEntries.length) {
      lines.push(`➖ Reduced qty:`);
      reducedEntries.forEach((r) => lines.push(`   • ${r.entry_date}: ${Number(r.quantity)} L`));
    }
    if (prods.length) {
      lines.push(`🧺 Products: ${formatINR(bill.product_amount)}`);
      (prods as any[]).forEach((p) => lines.push(`   • ${p.sale_date} ${p.products?.name} ${Number(p.quantity)}${p.products?.unit ?? ""} = ${formatINR(p.amount)}`));
    }
    if (Number(bill.previous_due) > 0) lines.push(`📌 Previous due: ${formatINR(bill.previous_due)}`);
    lines.push("");
    lines.push(`*Total: ${formatINR(bill.total_amount)}*`);
    lines.push(`Paid: ${formatINR(bill.paid_amount)}`);
    lines.push(`*Remaining: ${formatINR(remaining)}*`);
    lines.push("");
    lines.push(`*PAYMENT DETAILS*`);
    lines.push(`PhonePe: 6281785378`);
    lines.push(`Name: Gopalam Suneetha`);
    if (business?.phone) { lines.push(""); lines.push(`— ${business.business_name || ""} · ${business.phone}`); }

    const text = lines.join("\n");
    const phone = (c?.phone || "").replace(/[^\d]/g, "");
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, "_blank");
  }

  const totalPayable = (bills as any[]).reduce((s, b) => s + Number(b.total_amount), 0);
  const totalPaid = (bills as any[]).reduce((s, b) => s + Number(b.paid_amount), 0);

  const q = search.trim().toLowerCase();
  const filteredBills = q
    ? (bills as any[]).filter((b) => {
        const c = custMap.get(b.customer_id);
        const name = (c?.name || "").toLowerCase();
        const phone = (c?.phone || "").toLowerCase();
        return name.includes(q) || phone.includes(q);
      })
    : (bills as any[]);

  return (
    <>
      <PageHeader
        title="Monthly Billing"
        action={<Button onClick={() => generate.mutate()} disabled={generate.isPending}>{generate.isPending ? "Generating…" : "Generate bills"}</Button>}
      />
      <PageContent>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5"><Label>Month</Label><Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-auto" /></div>
          <Card className="p-3"><div className="text-xs text-muted-foreground">Total payable</div><div className="font-bold">{formatINR(totalPayable)}</div></Card>
          <Card className="p-3"><div className="text-xs text-muted-foreground">Collected</div><div className="font-bold text-success">{formatINR(totalPaid)}</div></Card>
          <Card className="p-3"><div className="text-xs text-muted-foreground">Pending</div><div className="font-bold text-destructive">{formatINR(totalPayable - totalPaid)}</div></Card>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customer by name or mobile number"
            className="pl-9 h-11"
          />
        </div>

        <div className="space-y-3 md:space-y-4">
          {filteredBills.length === 0 && (
            <Card className="p-4 text-sm text-muted-foreground">
              {(bills as any[]).length === 0 ? 'No bills for this month. Click "Generate bills".' : "No customers match your search."}
            </Card>
          )}
          {filteredBills.map((b) => {
            const c = custMap.get(b.customer_id);
            const remaining = Number(b.total_amount) - Number(b.paid_amount);
            return (
              <Card key={b.id} className="p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-bold text-base sm:text-lg truncate">{c?.name}</div>
                    <div className="text-sm text-muted-foreground mt-0.5">
                      {Number(b.milk_days ?? 0)} milk days • Milk {formatINR(b.milk_amount)} • Products {formatINR(b.product_amount)} • Prev {formatINR(b.previous_due)}
                    </div>
                  </div>
                  <div className="text-left sm:text-right shrink-0">
                    <div className="font-bold text-xl sm:text-2xl">{formatINR(b.total_amount)}</div>
                    <div className="flex items-center gap-2 sm:justify-end mt-1">
                      <Badge variant={b.status === "paid" ? "default" : b.status === "partial" ? "secondary" : "destructive"} className="capitalize">{b.status}</Badge>
                      <span className="text-xs text-muted-foreground">Rem {formatINR(remaining)}</span>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 pt-1 border-t">
                  <Button size="sm" variant="outline" onClick={() => setDetailsOpen(b)} className="min-h-11 flex-1 sm:flex-none px-4">
                    <Eye className="h-4 w-4 mr-1.5" />Details
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setPayOpen(b)} className="min-h-11 flex-1 sm:flex-none px-4">
                    <IndianRupee className="h-4 w-4 mr-1.5" />Payment
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => downloadPDF(b)} className="min-h-11 flex-1 sm:flex-none px-4">
                    <FileText className="h-4 w-4 mr-1.5" />PDF
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => whatsapp(b)} className="min-h-11 flex-1 sm:flex-none px-4">
                    <Send className="h-4 w-4 mr-1.5" />WhatsApp
                  </Button>
                  <Button size="sm" variant="outline" onClick={async () => { setPrintData({ bill: b, details: await loadBillDetails(b) }); }} className="min-h-11 flex-1 sm:flex-none px-4">
                    <Printer className="h-4 w-4 mr-1.5" />Print
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button size="sm" variant="outline" className="min-h-11 flex-1 sm:flex-none px-4 text-destructive hover:text-destructive">
                        <Trash2 className="h-4 w-4 mr-1.5" />Delete
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete this bill?</AlertDialogTitle>
                      </AlertDialogHeader>
                      <p className="text-sm text-muted-foreground">
                        {Number(b.paid_amount) > 0
                          ? `This bill has ${formatINR(b.paid_amount)} in payments recorded against it. Deleting the bill will NOT delete those payments — only use this to remove a bill that was generated twice by mistake.`
                          : "This only removes the bill itself. Use this to clean up a duplicate created by mistake, e.g. from generating bills twice."}
                      </p>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={() => delBill.mutate(b.id)}>Delete</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </Card>
            );
          })}
        </div>
      </PageContent>

      <BillDetailsDialog bill={detailsOpen} customer={detailsOpen ? custMap.get(detailsOpen.customer_id) : null} onClose={() => setDetailsOpen(null)} />

      <PrintBillDialog
        data={printData}
        customer={printData ? custMap.get(printData.bill.customer_id) : null}
        business={business}
        onClose={() => setPrintData(null)}
      />

      <RecordPaymentDialog
        bill={payOpen}
        customer={payOpen ? custMap.get(payOpen.customer_id) : null}
        onClose={() => setPayOpen(null)}
        qc={qc}
      />
    </>
  );
}

// Record Payment dialog — enforces that a payment can never exceed the
// bill's remaining due amount. Always re-checks the latest bill state
// from the database right before saving, so two rapid/concurrent
// payments (or a stale dialog) can never push a bill into negative
// "remaining due".
function RecordPaymentDialog({ bill, customer, onClose, qc }: any) {
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);

  const remaining = bill ? Math.max(0, Number((Number(bill.total_amount) - Number(bill.paid_amount)).toFixed(2))) : 0;
  const fullyPaid = !!bill && remaining <= 0;

  // Reset the amount field to the current remaining due whenever a
  // (new) bill is opened for payment.
  useEffect(() => {
    if (bill) setAmount(remaining > 0 ? remaining.toFixed(2) : "0.00");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bill?.id]);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!bill || fullyPaid) {
      toast.error("This bill has already been fully paid.");
      return;
    }
    const fd = new FormData(e.currentTarget);
    const entered = Number(fd.get("amount") || 0);
    if (!(entered > 0)) return toast.error("Amount required");

    setSaving(true);
    try {
      // Re-read the bill fresh right before saving so the check is
      // against the true current remaining due, not a possibly stale
      // value held in the dialog. Local read — no network needed.
      const freshBill = await bills_repo.get(bill.id);
      if (!freshBill) throw new Error("Could not load bill");

      const freshRemaining = Number(freshBill.total_amount) - Number(freshBill.paid_amount);
      if (freshRemaining <= 0) {
        toast.error("This bill has already been fully paid.");
        return;
      }
      if (entered > freshRemaining + 0.001) {
        toast.error("Payment amount cannot exceed the remaining balance.");
        return;
      }

      await payments_repo.create({
        customer_id: bill.customer_id,
        bill_id: bill.id,
        payment_date: String(fd.get("payment_date") || todayISO()),
        amount: entered,
        method: String(fd.get("method") || "cash"),
        note: String(fd.get("note") ?? "") || null,
      });

      const newPaid = Number((Number(freshBill.paid_amount) + entered).toFixed(2));
      const newRemaining = Number(freshBill.total_amount) - newPaid;
      const status: "paid" | "partial" | "pending" = newRemaining <= 0 ? "paid" : newPaid > 0 ? "partial" : "pending";
      await bills_repo.update(bill.id, { paid_amount: newPaid, status });

      toast.success("Payment recorded");
      onClose();
      invalidateAllAppData(qc);
    } catch (err: any) {
      toast.error(err.message || "Could not record payment");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={!!bill} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Record payment</DialogTitle></DialogHeader>
        {bill && (
          <>
            <Card className="p-3 space-y-1">
              <div className="font-semibold mb-1">{customer?.name}</div>
              <Row label="Total Bill" value={formatINR(bill.total_amount)} />
              <Row label="Already Paid" value={formatINR(bill.paid_amount)} />
              <div className="border-t pt-1 mt-1"><Row label="Remaining Due" value={formatINR(remaining)} bold /></div>
            </Card>

            {fullyPaid ? (
              <div className="rounded-md bg-success/10 text-success text-sm p-3 text-center">
                This bill has already been fully paid.
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5"><Label>Date</Label><Input name="payment_date" type="date" defaultValue={todayISO()} max={todayISO()} /></div>
                  <div className="space-y-1.5">
                    <Label>Amount</Label>
                    <Input
                      name="amount"
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                    />
                  </div>
                </div>
                <div className="space-y-1.5"><Label>Method</Label>
                  <select name="method" defaultValue="cash" className="w-full h-10 rounded-md border bg-background px-3 text-sm">
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="bank">Bank Transfer</option>
                    <option value="card">Card</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div className="space-y-1.5"><Label>Remarks</Label><Input name="note" placeholder="Optional remarks" /></div>
                <DialogFooter><Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</Button></DialogFooter>
              </form>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function BillDetailsDialog({ bill, customer, onClose }: any) {
  const monthISO = bill?.bill_month;
  const first = monthISO;
  const last = monthISO ? toLastOfMonth(monthISO) : "";

  const { data: dqAll = [] } = useOfflineList<DailyQuantity>("daily_quantities");
  const dq = useMemo(() => {
    if (!bill) return [];
    return dedupeByDate(
      dqAll.filter((r) => r.customer_id === bill.customer_id && r.entry_date >= first && r.entry_date <= last),
      "entry_date",
      "updated_at",
    ).sort((a, b) => a.entry_date.localeCompare(b.entry_date));
  }, [dqAll, bill, first, last]);

  const { data: holsAll = [] } = useOfflineList<CustomerHoliday>("customer_holidays");
  const hols = useMemo(() => {
    if (!bill) return [];
    return dedupeByDate(
      holsAll.filter((r) => r.customer_id === bill.customer_id && r.holiday_date >= first && r.holiday_date <= last),
      "holiday_date",
    ).sort((a, b) => a.holiday_date.localeCompare(b.holiday_date));
  }, [holsAll, bill, first, last]);

  const { data: prodSalesAll = [] } = useOfflineList<ProductSale>("product_sales");
  const { data: productsAll = [] } = useOfflineList<Product>("products");
  const productById = useMemo(() => {
    const m: Record<string, Product> = {};
    productsAll.forEach((p) => { m[p.id] = p; });
    return m;
  }, [productsAll]);
  const prods = useMemo(() => {
    if (!bill) return [];
    return prodSalesAll
      .filter((r) => r.customer_id === bill.customer_id && r.sale_date >= first && r.sale_date <= last)
      .sort((a, b) => a.sale_date.localeCompare(b.sale_date))
      .map((p) => ({ ...p, products: { name: productById[p.product_id]?.name, unit: productById[p.product_id]?.unit } }));
  }, [prodSalesAll, productById, bill, first, last]);

  const { data: paysAll = [] } = useOfflineList<Payment>("payments");
  const pays = useMemo(() => {
    if (!bill) return [];
    return paysAll.filter((p) => p.bill_id === bill.id).sort((a, b) => a.payment_date.localeCompare(b.payment_date));
  }, [paysAll, bill]);

  const qc = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editMethod, setEditMethod] = useState("cash");
  const [editNote, setEditNote] = useState("");

  // Recompute paid_amount / status on the bill from a given set of
  // remaining payments (i.e. after an edit or delete), and persist it.
  // No schema changes — just recalculates the same existing columns
  // that bill generation itself writes.
  async function recalcBill(remainingPays: any[]) {
    const newPaid = Number(remainingPays.reduce((s, p) => s + Number(p.amount), 0).toFixed(2));
    const status: "paid" | "partial" | "pending" =
      newPaid >= Number(bill.total_amount) ? "paid" : newPaid > 0 ? "partial" : "pending";
    await bills_repo.update(bill.id, { paid_amount: newPaid, status });
  }

  function startEdit(p: any) {
    setEditingId(p.id);
    setEditAmount(String(Number(p.amount)));
    setEditDate(p.payment_date);
    setEditMethod(p.method);
    setEditNote(p.note ?? "");
  }
  function cancelEdit() {
    setEditingId(null);
  }

  const editPayment = useMutation({
    mutationFn: async () => {
      const newAmount = Number(editAmount);
      if (!(newAmount > 0)) throw new Error("Enter a valid amount");
      // The new total paid (all other payments + this one's new amount)
      // must never exceed the bill total.
      const otherPaid = (pays as any[]).filter((p) => p.id !== editingId).reduce((s, p) => s + Number(p.amount), 0);
      if (otherPaid + newAmount > Number(bill.total_amount) + 0.001) {
        throw new Error("Payment amount cannot exceed the remaining balance.");
      }
      await payments_repo.update(editingId!, {
        amount: newAmount, payment_date: editDate, method: editMethod, note: editNote || null,
      });

      const updatedPays = (pays as any[]).map((p) => (p.id === editingId ? { ...p, amount: newAmount } : p));
      await recalcBill(updatedPays);
    },
    onSuccess: () => { toast.success("Payment updated"); setEditingId(null); invalidateAllAppData(qc); },
    onError: (e: any) => toast.error(e.message),
  });

  const deletePayment = useMutation({
    mutationFn: async (id: string) => {
      await payments_repo.remove(id);
      const remainingPays = (pays as any[]).filter((p) => p.id !== id);
      await recalcBill(remainingPays);
    },
    onSuccess: () => { toast.success("Payment deleted"); invalidateAllAppData(qc); },
    onError: (e: any) => toast.error(e.message),
  });

  if (!bill) return null;
  const remaining = Number(bill.total_amount) - Number(bill.paid_amount);
  const statusColor = bill.status === "paid" ? "text-success" : bill.status === "partial" ? "text-warning" : "text-destructive";

  return (
    <Dialog open={!!bill} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Bill details — {customer?.name}</DialogTitle></DialogHeader>
        <div className="space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-2">
            <div><span className="text-muted-foreground">Month:</span> <b>{monthLabel(bill.bill_month)}</b></div>
            <div><span className="text-muted-foreground">Default qty:</span> <b>{Number(customer?.default_quantity ?? 0)} L</b></div>
            <div><span className="text-muted-foreground">Rate:</span> <b>₹{Number(customer?.price_per_liter ?? 0)}/L</b></div>
            <div><span className="text-muted-foreground">Total litres:</span> <b>{Number(bill.milk_liters).toFixed(2)} L</b></div>
            <div><span className="text-muted-foreground">Milk days:</span> <b>{Number(bill.milk_days ?? 0)}</b></div>
          </div>

          <div>
            <div className="font-semibold mb-1">Daily quantity entries ({dq.length})</div>
            <Card className="p-0 max-h-40 overflow-auto divide-y">
              {dq.length === 0 && <div className="p-2 text-muted-foreground">No custom entries — all days used default.</div>}
              {(dq as any[]).map((r) => (
                <div key={r.entry_date} className="p-2 flex justify-between"><span>{r.entry_date}</span><b>{Number(r.quantity)} L</b></div>
              ))}
            </Card>
          </div>

          <div>
            <div className="font-semibold mb-1">Holidays ({hols.length}) — 0 L</div>
            <Card className="p-2 text-sm">
              {hols.length === 0 ? <span className="text-muted-foreground">None</span> :
                (hols as any[]).map((h) => <span key={h.holiday_date} className="inline-block mr-2 mb-1 px-2 py-0.5 rounded bg-destructive/10 text-destructive">{h.holiday_date}</span>)}
            </Card>
          </div>

          <div>
            <div className="font-semibold mb-1">Products purchased ({prods.length})</div>
            <Card className="p-0 max-h-40 overflow-auto divide-y">
              {prods.length === 0 && <div className="p-2 text-muted-foreground">No products.</div>}
              {(prods as any[]).map((p, i) => (
                <div key={i} className="p-2 flex justify-between">
                  <span>{p.sale_date} · {p.products?.name} ({Number(p.quantity)} {p.products?.unit})</span>
                  <b>{formatINR(p.amount)}</b>
                </div>
              ))}
            </Card>
          </div>

          <Card className="p-3 space-y-1">
            <Row label={`Milk charges (${Number(bill.milk_liters).toFixed(2)} L)`} value={formatINR(bill.milk_amount)} />
            <Row label="Products" value={formatINR(bill.product_amount)} />
            <Row label="Previous due" value={formatINR(bill.previous_due)} />
            <div className="border-t pt-1 mt-1"><Row label="Total payable" value={formatINR(bill.total_amount)} bold /></div>
            <Row label="Amount received" value={formatINR(bill.paid_amount)} />
            <Row label="Remaining due" value={formatINR(remaining)} bold />
            <div className={"pt-1 " + statusColor}>Status: <b className="capitalize">{bill.status}</b></div>
          </Card>

          <div>
            <div className="font-semibold mb-1">Payments received ({pays.length})</div>
            <Card className="p-0 divide-y">
              {pays.length === 0 && <div className="p-2 text-muted-foreground">No payments yet.</div>}
              {(pays as any[]).map((p) =>
                editingId === p.id ? (
                  <div key={p.id} className="p-2 space-y-2 bg-muted/40">
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1"><Label className="text-xs">Date</Label><Input type="date" value={editDate} max={todayISO()} onChange={(e) => setEditDate(e.target.value)} /></div>
                      <div className="space-y-1"><Label className="text-xs">Amount</Label><Input type="number" step="0.01" min="0.01" value={editAmount} onChange={(e) => setEditAmount(e.target.value)} /></div>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Method</Label>
                      <select value={editMethod} onChange={(e) => setEditMethod(e.target.value)} className="w-full h-9 rounded-md border bg-background px-3 text-sm">
                        <option value="cash">Cash</option>
                        <option value="upi">UPI</option>
                        <option value="bank">Bank Transfer</option>
                        <option value="card">Card</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                    <div className="space-y-1"><Label className="text-xs">Remarks</Label><Input value={editNote} onChange={(e) => setEditNote(e.target.value)} placeholder="Optional remarks" /></div>
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="outline" onClick={cancelEdit} disabled={editPayment.isPending}>Cancel</Button>
                      <Button size="sm" onClick={() => editPayment.mutate()} disabled={editPayment.isPending}>{editPayment.isPending ? "Saving…" : "Save"}</Button>
                    </div>
                  </div>
                ) : (
                  <div key={p.id} className="p-2 flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate">{p.payment_date} · {p.method}{p.note ? ` · ${p.note}` : ""}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <b className="text-success">{formatINR(p.amount)}</b>
                      <Button size="sm" variant="ghost" onClick={() => startEdit(p)}>Edit</Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild><Button size="sm" variant="ghost" className="text-destructive">Delete</Button></AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader><AlertDialogTitle>Delete this payment?</AlertDialogTitle></AlertDialogHeader>
                          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => deletePayment.mutate(p.id)}>Delete</AlertDialogAction></AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </div>
                )
              )}
            </Card>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ───────────────────────── Printable bill (A4 / 58 mm / 80 mm) ─────────────────────────
// Uses the saved bill row's own totals (same numbers as the Billing page) —
// nothing is recalculated here. Paper size + detailed option only change layout.
type PaperSize = "a4" | "58" | "80";
const PRINT_PHONEPE = "6281785378";
const PRINT_PAYEE = "Gopalam Suneetha";

function money(n: any) {
  return "₹" + Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function dmy(iso: string) {
  const [y, m, d] = String(iso).slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

function printCss(paper: PaperSize) {
  const page = paper === "a4" ? "A4" : `${paper}mm auto`;
  const margin = paper === "a4" ? "10mm" : "2mm";
  return `
@page { size: ${page}; margin: ${margin}; }
#bill-print-root { display: none; }
.bill-sheet { background:#fff; color:#000; font-family: Arial, Helvetica, sans-serif; letter-spacing:normal; word-spacing:normal; text-transform:none; box-sizing:border-box; margin:0 auto; font-size:12px; line-height:1.35; padding:6mm; border:1px solid #000; width:100%; max-width:190mm; }
.bill-sheet[data-paper="58"] { max-width:54mm; font-size:9px; padding:1.5mm; border:none; }
.bill-sheet[data-paper="80"] { max-width:76mm; font-size:10.5px; padding:2mm; border:none; }
.bill-sheet *, .bill-sheet *::before, .bill-sheet *::after { box-sizing:border-box; letter-spacing:normal; }
.bill-sheet .c { text-align:center; }
.bill-sheet .r { text-align:right; white-space:nowrap; }
.bill-sheet .b { font-weight:700; }
.bill-sheet .name { font-size:1.55em; font-weight:700; text-transform:uppercase; }
.bill-sheet .title { font-weight:700; text-align:center; border-top:1px solid #000; border-bottom:1px solid #000; padding:2px 0; margin:6px 0; }
.bill-sheet .row { display:flex; justify-content:space-between; gap:6px; }
.bill-sheet .sep { border-top:1px solid #000; margin:6px 0; }
.bill-sheet .dash { border-top:1px dashed #000; margin:6px 0; }
.bill-sheet table { width:100%; border-collapse:collapse; }
.bill-sheet th { text-align:left; border-bottom:1px solid #000; padding:2px 0; font-weight:700; }
.bill-sheet th.r { text-align:right; }
.bill-sheet td { padding:2px 0; vertical-align:top; }
.bill-sheet .days { display:grid; grid-template-columns:repeat(var(--cols,2),1fr); gap:0 10px; }
.bill-sheet .small { font-size:0.9em; }
@media print {
  html, body { background:#fff !important; margin:0 !important; padding:0 !important; height:auto !important; overflow:visible !important; }
  body > *:not(#bill-print-root) { display:none !important; }
  #bill-print-root { display:block !important; }
  .bill-sheet { max-width:none; margin:0; }
  .bill-sheet .keep { break-inside:avoid; }
}`;
}

function BillSheet({ bill, customer, business, details, paper, detailed }: any) {
  const { dq, hols, prods, pays } = details;
  const defaultQ = Number(customer?.default_quantity ?? 0);
  const rate = Number(customer?.price_per_liter ?? 0);
  const remaining = Number(bill.total_amount) - Number(bill.paid_amount);
  const prevDue = Number(bill.previous_due ?? 0);
  const billNo = `${String(bill.bill_month).slice(0, 7).replace("-", "")}-${String(bill.id).replace(/-/g, "").slice(-5).toUpperCase()}`;
  const billDate = bill.generated_at ? dmy(String(bill.generated_at).slice(0, 10)) : dmy(todayISO());
  const address = (customer as any)?.address;

  const extra = (dq as any[]).filter((r) => Number(r.quantity) > defaultQ);
  const reduced = (dq as any[]).filter((r) => Number(r.quantity) < defaultQ);
  const dd = (iso: string) => iso.slice(8);

  const days = useMemo(() => {
    if (!detailed) return [];
    const [y, m] = String(bill.bill_month).split("-").map(Number);
    const n = new Date(y, m, 0).getDate();
    const qtyBy = new Map<string, number>((dq as any[]).map((r) => [r.entry_date, Number(r.quantity)]));
    const hol = new Set((hols as any[]).map((h) => h.holiday_date));
    const out: { label: string; text: string }[] = [];
    for (let d = 1; d <= n; d++) {
      const dayStr = String(d).padStart(2, "0");
      const iso = `${String(bill.bill_month).slice(0, 8)}${dayStr}`;
      const label = `${dayStr}/${String(m).padStart(2, "0")}`;
      if (hol.has(iso)) out.push({ label, text: "Holiday" });
      else out.push({ label, text: `${qtyBy.has(iso) ? qtyBy.get(iso) : defaultQ} L` });
    }
    return out;
  }, [detailed, bill.bill_month, dq, hols, defaultQ]);

  return (
    <div className="bill-sheet" data-paper={paper}>
      <div className="c">
        <div className="name">{business?.business_name || "Dairy"}</div>
        {business?.address && <div className="small">{business.address}</div>}
        {business?.phone && <div className="small">Mobile: {business.phone}</div>}
      </div>
      <div className="title">MILK BILL / INVOICE</div>

      <div className="row"><span>Bill No: <b>{billNo}</b></span><span>Date: {billDate}</span></div>
      <div>Billing Period: <b>{monthLabel(bill.bill_month)}</b></div>
      <div className="sep" />
      <div>Customer: <b>{customer?.name}</b></div>
      {customer?.phone && <div>Mobile: {customer.phone}</div>}
      {address && <div>Address: {address}</div>}
      <div className="sep" />

      <table className="keep">
        <thead>
          <tr><th>Description</th><th className="r">Qty</th><th className="r">Rate</th><th className="r">Amount</th></tr>
        </thead>
        <tbody>
          <tr>
            <td>Milk ({Number(bill.milk_days ?? 0)} days)</td>
            <td className="r">{Number(bill.milk_liters).toFixed(2)} L</td>
            <td className="r">{money(rate)}</td>
            <td className="r">{money(bill.milk_amount)}</td>
          </tr>
          {(prods as any[]).length > 0
            ? (prods as any[]).map((p, i) => (
                <tr key={i}>
                  <td>{p.products?.name ?? "Product"} <span className="small">({dmy(p.sale_date).slice(0, 5)})</span></td>
                  <td className="r">{Number(p.quantity)} {p.products?.unit ?? ""}</td>
                  <td className="r">{money(p.unit_price)}</td>
                  <td className="r">{money(p.amount)}</td>
                </tr>
              ))
            : Number(bill.product_amount) > 0 && (
                <tr><td>Additional products</td><td className="r">-</td><td className="r">-</td><td className="r">{money(bill.product_amount)}</td></tr>
              )}
          {prevDue > 0 && (
            <tr><td>Previous outstanding due</td><td className="r">-</td><td className="r">-</td><td className="r">{money(prevDue)}</td></tr>
          )}
        </tbody>
      </table>
      <div className="sep" />
      <div className="keep">
        <div className="row b"><span>Total Payable</span><span>{money(bill.total_amount)}</span></div>
        <div className="row"><span>Amount Paid</span><span>{money(bill.paid_amount)}</span></div>
        <div className="row b"><span>Balance Due</span><span>{money(remaining)}</span></div>
      </div>
      <div className="sep" />

      <div className="small keep">
        <div className="b">Delivery summary</div>
        <div>Default {defaultQ} L/day @ {money(rate)}/L · {Number(bill.milk_days ?? 0)} milk days</div>
        {(hols as any[]).length > 0 && <div>Holidays ({(hols as any[]).length}): {(hols as any[]).map((h) => dd(h.holiday_date)).join(", ")}</div>}
        {extra.length > 0 && <div>Extra milk: {extra.map((r) => `${dd(r.entry_date)} (${Number(r.quantity)} L)`).join(", ")}</div>}
        {reduced.length > 0 && <div>Reduced: {reduced.map((r) => `${dd(r.entry_date)} (${Number(r.quantity)} L)`).join(", ")}</div>}
      </div>

      {detailed && (
        <>
          <div className="dash" />
          <div className="small">
            <div className="b">Date-wise milk delivery</div>
            <div className="days" style={{ ["--cols" as any]: paper === "a4" ? 4 : 2 }}>
              {days.map((d) => (
                <div key={d.label} className="row"><span>{d.label}</span><span>{d.text}</span></div>
              ))}
            </div>
          </div>
          {(pays as any[]).length > 0 && (
            <>
              <div className="dash" />
              <div className="small keep">
                <div className="b">Payments received</div>
                {(pays as any[]).map((p) => (
                  <div key={p.id} className="row"><span>{dmy(p.payment_date)} · {p.method}</span><span>{money(p.amount)}</span></div>
                ))}
              </div>
            </>
          )}
        </>
      )}

      <div className="sep" />
      <div className="small keep">
        <div className="b">Payment details</div>
        <div>Pay by: Cash / UPI / PhonePe</div>
        <div>PhonePe: {PRINT_PHONEPE}</div>
        <div>Name: {PRINT_PAYEE}</div>
      </div>
      <div className="dash" />
      <div className="c b">Thank you for your business!</div>
    </div>
  );
}

function PrintBillDialog({ data, customer, business, onClose }: any) {
  const [paper, setPaper] = useState<PaperSize>(() => {
    try {
      const v = localStorage.getItem("billPrintPaper");
      return v === "a4" || v === "58" || v === "80" ? v : "58";
    } catch {
      return "58";
    }
  });
  const [detailed, setDetailed] = useState(false);
  const billId = data?.bill?.id;
  useEffect(() => { setDetailed(false); }, [billId]);

  function changePaper(p: PaperSize) {
    setPaper(p);
    try { localStorage.setItem("billPrintPaper", p); } catch { /* ignore */ }
  }
  function doPrint() {
    const prev = document.title;
    document.title = `bill-${(customer?.name || "customer").replace(/\s+/g, "_")}-${String(data.bill.bill_month).slice(0, 7)}`;
    window.print();
    document.title = prev;
  }

  if (!data) return null;
  const sheet = (
    <BillSheet bill={data.bill} customer={customer} business={business} details={data.details} paper={paper} detailed={detailed} />
  );

  return (
    <>
      <Dialog open onOpenChange={(v) => !v && onClose()}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Print bill — {customer?.name}</DialogTitle></DialogHeader>
          <div className="flex flex-wrap items-end gap-4">
            <div className="space-y-1.5">
              <Label>Paper size</Label>
              <select value={paper} onChange={(e) => changePaper(e.target.value as PaperSize)} className="h-10 rounded-md border bg-background px-3 text-sm">
                <option value="58">Thermal 58 mm</option>
                <option value="80">Thermal 80 mm</option>
                <option value="a4">A4</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-sm min-h-10 cursor-pointer">
              <input type="checkbox" className="h-4 w-4" checked={detailed} onChange={(e) => setDetailed(e.target.checked)} />
              Detailed bill (date-wise quantities)
            </label>
          </div>
          <div className="rounded-md border bg-muted/40 p-3 overflow-auto max-h-[55vh]">{sheet}</div>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>Close</Button>
            <Button onClick={doPrint}><Printer className="h-4 w-4 mr-1.5" />Print</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {createPortal(
        <div id="bill-print-root">
          <style>{printCss(paper)}</style>
          {sheet}
        </div>,
        document.body,
      )}
    </>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return <div className="flex justify-between"><span className="text-muted-foreground">{label}</span><span className={bold ? "font-bold" : ""}>{value}</span></div>;
}