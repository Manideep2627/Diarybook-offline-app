import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { PageHeader, PageContent } from "@/components/page-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Search, Plus, Pencil, Trash2, RotateCw } from "lucide-react";
import { useOfflineList } from "@/hooks/useOfflineList";
import { repo, getOwnerId } from "@/lib/offline/repositories";
import { getDB } from "@/lib/offline/db";
import { invalidateAllAppData } from "@/lib/query-invalidation";
import { toast } from "sonner";
import { formatINR } from "@/lib/format";
import type { Customer, CustomerDue, MonthlyBill } from "@/lib/offline/types";

const duesRepo = repo<CustomerDue>("customer_dues");
const bills_repo = repo<MonthlyBill>("monthly_bills");

// Adds `amount` on top of whatever previous_due the customer's already-
// generated current-month bill has — never overwrites it — since that bill
// may already carry forward an unrelated unpaid balance from an earlier
// month that must not be erased. Shared by both the automatic fold-in
// (absorbPendingDue, below) and the manual "Re-add to billing" action
// (reAddDueToBilling, below); this part never touches the customer_dues
// row itself.
//
// Applied even if the bill already has a payment on it: this is
// additive-only, so it can only raise total_amount, never lower it below
// what's already been paid — the "previous_due is frozen" rule in "Generate
// bills"/recalcOne (billing.tsx) is about protecting against a shrink, not
// about blocking a same-direction increase. A bill that was "Paid" and then
// gets a new due added correctly reopens as "Partial".
async function foldAmountIntoCurrentBill(customerId: string, amount: number): Promise<"absorbed" | "no-bill"> {
  if (!(amount > 0)) return "no-bill";
  const currentMonthISO = new Date().toISOString().slice(0, 7) + "-01";
  const currentBill = await getDB()
    .monthly_bills.where("customer_id")
    .equals(customerId)
    .and((b) => b.bill_month === currentMonthISO && b._sync_status !== "deleted")
    .first();
  if (!currentBill) return "no-bill";

  const milkAmount = Number(currentBill.milk_amount);
  const productAmount = Number(currentBill.product_amount);
  const paid = Number(currentBill.paid_amount);
  const newPrevDue = Number(currentBill.previous_due) + amount;
  const newTotal = milkAmount + productAmount + newPrevDue;
  const status: "paid" | "partial" | "pending" = paid >= newTotal ? "paid" : paid > 0 ? "partial" : "pending";
  await bills_repo.update(currentBill.id, {
    previous_due: newPrevDue,
    total_amount: newTotal,
    status,
  });
  return "absorbed";
}

// Folds whatever's CURRENTLY pending on a customer_dues row into their
// already-generated current-month bill, then resets the pending balance to
// 0 — mirrors exactly what "Generate bills" does for a brand-new bill in
// billing.tsx. customer_dues.amount always represents a "pending, not yet
// billed" balance; once it's added into a bill's previous_due it's
// considered absorbed and must reset to 0, or it would get added again at
// the next bill generation too. last_amount is left untouched here — it
// already holds this same figure, set at the moment it was typed in — so
// the Dues page keeps showing "added ₹X to this month's bill" afterward.
async function absorbPendingDue(customerId: string, dueRecordId: string): Promise<"absorbed" | "no-bill"> {
  const dueRow = await getDB().customer_dues.get(dueRecordId);
  const pending = dueRow ? Number(dueRow.amount) : 0;
  if (!(pending > 0)) return "no-bill";

  const result = await foldAmountIntoCurrentBill(customerId, pending);
  if (result === "absorbed") {
    await duesRepo.update(dueRecordId, { amount: 0 });
  }
  return result;
}

// Manually re-folds a due's last-added amount into the current-month bill
// again, regardless of whether it's already been absorbed once — e.g. the
// bill didn't exist yet the first time, or the owner deliberately wants to
// add that same figure again. Always uses last_amount (what's shown on the
// card), not the current pending balance, since that may already be 0 from
// an earlier absorb.
async function reAddDueToBilling(customerId: string, dueRecordId: string): Promise<"absorbed" | "no-bill" | "nothing-to-add"> {
  const dueRow = await getDB().customer_dues.get(dueRecordId);
  const amount = dueRow ? Number(dueRow.last_amount ?? dueRow.amount) : 0;
  if (!(amount > 0)) return "nothing-to-add";

  const result = await foldAmountIntoCurrentBill(customerId, amount);
  if (result === "absorbed") {
    await duesRepo.update(dueRecordId, { amount: 0 });
  }
  return result;
}

function absorbSuffix(result: "absorbed" | "no-bill"): string {
  if (result === "absorbed") return " and added to this month's bill";
  return " — no bill generated for this month yet, so it'll apply once one is";
}

export const Route = createFileRoute("/_authenticated/dues")({
  component: DuesPage,
});

function DuesPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerDue | null>(null);

  const { data: customersRaw = [] } = useOfflineList<Customer>("customers");
  const { data: duesRaw = [] } = useOfflineList<CustomerDue>("customer_dues");

  const customers = useMemo(() => {
    const map = new Map<string, Customer>();
    customersRaw.forEach((c) => map.set(c.id, c));
    return map;
  }, [customersRaw]);

  const dues = useMemo(() => {
    // Keep showing a due even after it's been folded into a bill (amount
    // reset to 0) as long as last_amount remembers what was added — only
    // drop it once it's been deleted outright.
    return duesRaw
      .filter((d) => d._sync_status !== "deleted" && (Number(d.amount) > 0 || Number(d.last_amount ?? 0) > 0))
      .sort((a, b) => {
        const nameA = customers.get(a.customer_id)?.name ?? "";
        const nameB = customers.get(b.customer_id)?.name ?? "";
        return nameA.localeCompare(nameB);
      });
  }, [duesRaw, customers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return dues;
    return dues.filter((d) => {
      const c = customers.get(d.customer_id);
      const name = (c?.name ?? "").toLowerCase();
      const phone = (c?.phone ?? "").toLowerCase();
      return name.includes(q) || phone.includes(q);
    });
  }, [dues, search, customers]);

  return (
    <>
      <PageHeader
        title="Dues"
        action={
          <Button onClick={() => { setEditing(null); setOpen(true); }} size="sm">
            <Plus className="h-4 w-4 mr-1" /> Add Due
          </Button>
        }
      />
      <PageContent>
        <div className="relative mb-4">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search by name or phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-11"
          />
        </div>

        <div className="space-y-3">
          {filtered.map((due) => {
            const customer = customers.get(due.customer_id);
            const pending = Number(due.amount);
            const lastAdded = Number(due.last_amount ?? due.amount);
            const isAbsorbed = pending <= 0.001 && lastAdded > 0;
            const displayAmount = isAbsorbed ? lastAdded : pending;
            return (
              <Card key={due.id} className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold truncate">{customer?.name ?? "Unknown"}</div>
                    {customer?.phone && (
                      <div className="text-sm text-muted-foreground">{customer.phone}</div>
                    )}
                    <div className={"text-xs mt-1 " + (isAbsorbed ? "text-success" : "text-warning")}>
                      {isAbsorbed ? "Added to this month's bill" : "Pending — not yet billed"}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold text-lg">{formatINR(displayAmount)}</div>
                    <div className="flex items-center justify-end gap-1 mt-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => { setEditing(due); setOpen(true); }}
                        title="Edit due"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-primary"
                        title="Re-add to this month's bill"
                        onClick={async () => {
                          try {
                            const result = await reAddDueToBilling(due.customer_id, due.id);
                            if (result === "absorbed") {
                              toast.success(`${formatINR(lastAdded)} added to this month's bill`);
                              invalidateAllAppData(qc);
                            } else if (result === "no-bill") {
                              toast.error("No bill generated for this month yet");
                            } else {
                              toast.error("Nothing to add — set an amount first");
                            }
                          } catch (e: any) {
                            toast.error(e.message);
                          }
                        }}
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                      </Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button size="sm" variant="ghost" className="text-destructive" title="Delete due">
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Delete this due?</AlertDialogTitle>
                          </AlertDialogHeader>
                          <p className="text-sm text-muted-foreground">
                            This removes {customer?.name ?? "this customer"}'s due of{" "}
                            {formatINR(displayAmount)} entirely, including its history on this page. If it's
                            already been added into this month's bill, that bill's total is unaffected — use
                            Record Payment on the bill instead if you need to adjust what's owed there.
                          </p>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={async () => {
                                try {
                                  await duesRepo.remove(due.id);
                                  toast.success("Due deleted");
                                  invalidateAllAppData(qc);
                                } catch (e: any) {
                                  toast.error(e.message);
                                }
                              }}
                            >
                              Delete
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}

          {filtered.length === 0 && (
            dues.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 py-16">
                <p className="text-muted-foreground">No outstanding dues yet.</p>
                <Button onClick={() => { setEditing(null); setOpen(true); }}>
                  <Plus className="h-4 w-4 mr-1" /> Add Due
                </Button>
              </div>
            ) : (
              <div className="text-center text-muted-foreground py-10">No matches</div>
            )
          )}
        </div>
      </PageContent>

      <DueDialog
        open={open}
        onOpenChange={setOpen}
        editing={editing}
        customers={customersRaw}
        onSaved={() => invalidateAllAppData(qc)}
      />
    </>
  );
}

function DueDialog({ open, onOpenChange, editing, customers, onSaved }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  editing: CustomerDue | null;
  customers: Customer[];
  onSaved: () => void;
}) {
  const [customerQuery, setCustomerQuery] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      if (editing) {
        setSelectedCustomerId(editing.customer_id);
        // If this due's already been folded into a bill, amount reads 0 —
        // show the last figure that was actually added instead, so editing
        // starts from something meaningful rather than a blank 0.
        const shown = Number(editing.amount) > 0 ? Number(editing.amount) : Number(editing.last_amount ?? editing.amount);
        setAmount(String(shown));
        setCustomerQuery("");
      } else {
        setSelectedCustomerId("");
        setAmount("");
        setCustomerQuery("");
      }
    }
  }, [open, editing]);

  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId);

  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    const active = customers.filter((c) => c.status === "active");
    if (!q) return active.slice(0, 20);
    return active
      .filter((c) => {
        const name = c.name.toLowerCase();
        const phone = (c.phone ?? "").toLowerCase();
        return name.includes(q) || phone.includes(q);
      })
      .slice(0, 20);
  }, [customerQuery, customers]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing && !selectedCustomerId) return toast.error("Select a customer");
    const numAmount = Number(amount);
    if (!(numAmount > 0)) return toast.error("Enter a valid amount");

    setSaving(true);
    try {
      if (editing) {
        await duesRepo.update(editing.id, { amount: numAmount, last_amount: numAmount });
        const result = await absorbPendingDue(editing.customer_id, editing.id);
        toast.success(`Due updated${absorbSuffix(result)}`);
      } else {
        const ownerId = await getOwnerId();
        const existing = ownerId
          ? await getDB()
              .customer_dues
              .where("owner_id")
              .equals(ownerId)
              .and((d) => d.customer_id === selectedCustomerId && d._sync_status !== "deleted")
              .first()
          : undefined;

        if (existing) {
          const newAmount = Number(existing.amount) + numAmount;
          await duesRepo.update(existing.id, { amount: newAmount, last_amount: newAmount });
          const result = await absorbPendingDue(selectedCustomerId, existing.id);
          toast.success(`Due updated to ${formatINR(newAmount)}${absorbSuffix(result)}`);
        } else {
          const created = await duesRepo.create({
            customer_id: selectedCustomerId,
            amount: numAmount,
            last_amount: numAmount,
          });
          const result = await absorbPendingDue(selectedCustomerId, created.id);
          toast.success(`Due added${absorbSuffix(result)}`);
        }
      }
      onOpenChange(false);
      onSaved();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit Due" : "Add Due"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {!editing && (
            <div className="space-y-2">
              <Label>Customer</Label>
              {!selectedCustomerId ? (
                <>
                  <Input
                    placeholder="Search by name or phone..."
                    value={customerQuery}
                    onChange={(e) => setCustomerQuery(e.target.value)}
                    className="h-11"
                    autoFocus
                  />
                  <div className="border rounded-md max-h-48 overflow-auto">
                    {filteredCustomers.length === 0 ? (
                      <div className="p-3 text-sm text-muted-foreground text-center">
                        {customerQuery.trim() ? "No customers found" : "Type to search..."}
                      </div>
                    ) : (
                      filteredCustomers.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setSelectedCustomerId(c.id);
                            setCustomerQuery(c.name);
                          }}
                          className="w-full text-left px-3 py-2.5 text-sm hover:bg-accent border-b last:border-0"
                        >
                          <div className="font-medium">{c.name}</div>
                          {c.phone && (
                            <div className="text-xs text-muted-foreground">{c.phone}</div>
                          )}
                        </button>
                      ))
                    )}
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between rounded-md border p-3">
                  <div>
                    <div className="font-medium">{selectedCustomer?.name}</div>
                    {selectedCustomer?.phone && (
                      <div className="text-xs text-muted-foreground">{selectedCustomer.phone}</div>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSelectedCustomerId("");
                      setCustomerQuery("");
                    }}
                  >
                    Change
                  </Button>
                </div>
              )}
            </div>
          )}

          {editing && (
            <div className="space-y-1">
              <Label>Customer</Label>
              <div className="font-medium">
                {customers.find((c) => c.id === editing.customer_id)?.name}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Label>{editing ? "New Amount" : "Due Amount"}</Label>
            <Input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="2500"
              className="h-11"
            />
            {editing && (
              <p className="text-xs text-muted-foreground">
                {Number(editing.amount) > 0
                  ? `Current pending: ${formatINR(Number(editing.amount))}`
                  : `Last added: ${formatINR(Number(editing.last_amount ?? editing.amount))} (already added to this month's bill)`}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button type="submit" disabled={saving} className="w-full">
              {saving ? "Saving..." : editing ? "Update Due" : "Add Due"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}