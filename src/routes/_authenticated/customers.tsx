import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PageHeader, PageContent } from "@/components/page-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Plus, Pencil, Trash2, Search, Phone, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { invalidateAllAppData } from "@/lib/query-invalidation";
import { toast } from "sonner";
import { formatINR, monthKey, todayISO } from "@/lib/format";
import { calculateOutstanding } from "@/lib/billing-engine";
import { useOfflineList } from "@/hooks/useOfflineList";
import { repo } from "@/lib/offline/repositories";
import type { Customer as CustomerRecord, MonthlyBill } from "@/lib/offline/types";

export const Route = createFileRoute("/_authenticated/customers")({
  component: CustomersPage,
});

type Customer = CustomerRecord;

const customers_repo = repo<CustomerRecord>("customers");

function CustomersPage() {
  const qc = useQueryClient();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Customer | null>(null);
  const [open, setOpen] = useState(false);

  const { data: customersRaw = [] } = useOfflineList<CustomerRecord>("customers");
  const customers = useMemo(
    () => [...customersRaw].sort((a, b) => a.name.localeCompare(b.name)),
    [customersRaw],
  );

  // Aggregate outstanding per customer from monthly_bills — uses each
  // customer's single most recent bill only (see calculateOutstanding),
  // since summing multiple months per customer double-counts old debt
  // that's already baked into their latest bill's total_amount.
  const { data: bills = [] } = useOfflineList<MonthlyBill>("monthly_bills");
  const outstanding = useMemo(() => {
    const mStart = monthKey(new Date());
    const map: Record<string, number> = {};
    const byCustomer = new Map<string, MonthlyBill[]>();
    bills.forEach((b) => {
      const arr = byCustomer.get(b.customer_id) ?? [];
      arr.push(b);
      byCustomer.set(b.customer_id, arr);
    });
    byCustomer.forEach((customerBills, customerId) => {
      map[customerId] = calculateOutstanding(customerBills, mStart).totalOutstanding;
    });
    return map;
  }, [bills]);

  const del = useMutation({
    mutationFn: async (id: string) => {
      await customers_repo.remove(id);
    },
    onSuccess: () => { toast.success("Customer deleted"); invalidateAllAppData(qc); },
    onError: (e: any) => toast.error(e.message),
  });

  const filtered = customers.filter(
    (c) =>
      !query ||
      c.name.toLowerCase().includes(query.toLowerCase()) ||
      (c.phone ?? "").includes(query),
  );

  return (
    <>
      <PageHeader
        title="Customers"
        description={`${customers.length} total`}
        action={
          <Button onClick={() => { setEditing(null); setOpen(true); }} size="sm">
            <Plus className="h-4 w-4 mr-1" /> Add customer
          </Button>
        }
      />
      <PageContent>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search by name or phone…" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-9" />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {filtered.map((c) => {
            const due = outstanding[c.id] ?? 0;
            return (
              <Card key={c.id} className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold truncate">{c.name}</h3>
                      {c.status === "inactive" && <Badge variant="secondary">Inactive</Badge>}
                    </div>
                    {c.phone && (
                      <a href={`tel:${c.phone}`} className="flex items-center gap-1 text-xs text-muted-foreground mt-0.5">
                        <Phone className="h-3 w-3" /> {c.phone}
                      </a>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button variant="ghost" size="icon" onClick={() => { setEditing(c); setOpen(true); }}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button variant="ghost" size="icon"><Trash2 className="h-4 w-4 text-destructive" /></Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Delete {c.name}?</AlertDialogTitle>
                          <AlertDialogDescription>This deletes their deliveries, holidays, bills and payments.</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction onClick={() => del.mutate(c.id)}>Delete</AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <div className="text-muted-foreground">Default</div>
                    <div className="font-medium">{Number(c.default_quantity)} L</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Rate</div>
                    <div className="font-medium">₹{Number(c.price_per_liter)}/L</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Outstanding</div>
                    <div className={"font-medium " + (due > 0 ? "text-destructive" : "text-success")}>{formatINR(due)}</div>
                  </div>
                </div>
                <Link
                  to="/customers/$id"
                  params={{ id: c.id }}
                  className="mt-3 flex items-center justify-center gap-1 rounded-md border py-1.5 text-sm hover:bg-accent"
                >
                  View ledger <ChevronRight className="h-3 w-3" />
                </Link>
              </Card>
            );
          })}
          {filtered.length === 0 && (
            <div className="col-span-full text-center text-muted-foreground py-10">
              {customers.length === 0 ? "No customers yet. Add your first one!" : "No matches"}
            </div>
          )}
        </div>
      </PageContent>

      <CustomerDialog open={open} onOpenChange={setOpen} editing={editing} onSaved={() => { invalidateAllAppData(qc); }} />
    </>
  );
}

export function CustomerDialog({
  open, onOpenChange, editing, onSaved,
}: { open: boolean; onOpenChange: (v: boolean) => void; editing: Customer | null; onSaved: () => void }) {
  const [saving, setSaving] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    const fd = new FormData(e.currentTarget);
    const payload = {
      name: String(fd.get("name")).trim(),
      phone: String(fd.get("phone") ?? "").trim() || null,
      address: String(fd.get("address") ?? "").trim() || null,
      milk_type: String(fd.get("milk_type") ?? (editing ? editing.milk_type : "buffalo")) as any,
      default_quantity: Number(fd.get("default_quantity") ?? 0),
      price_per_liter: Number(fd.get("price_per_liter") ?? 0),
      joining_date: String(fd.get("joining_date") || todayISO()),
      status: String(fd.get("status") ?? "active") as any,
    };
    try {
      if (editing) await customers_repo.update(editing.id, payload);
      else await customers_repo.create(payload);
    } catch (err: any) {
      setSaving(false);
      return toast.error(err.message);
    }
    setSaving(false);
    toast.success(editing ? "Customer updated" : "Customer added");
    onOpenChange(false);
    onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>{editing ? "Edit customer" : "Add customer"}</DialogTitle></DialogHeader>
        <form onSubmit={onSubmit} className="space-y-3">
          <div className="space-y-1.5">
            <Label>Name</Label>
            <Input name="name" required defaultValue={editing?.name} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Phone</Label>
              <Input name="phone" type="tel" defaultValue={editing?.phone ?? ""} />
            </div>
            <div className="space-y-1.5">
              <Label>Milk type</Label>
              <Select name="milk_type" defaultValue={editing?.milk_type ?? "buffalo"}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="cow">Cow</SelectItem>
                  <SelectItem value="buffalo">Buffalo</SelectItem>
                  <SelectItem value="mixed">Mixed</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Default qty (L)</Label>
              <Input name="default_quantity" type="number" step="0.25" min="0" required defaultValue={editing?.default_quantity ?? 1} />
            </div>
            <div className="space-y-1.5">
              <Label>Price / L (₹)</Label>
              <Input name="price_per_liter" type="number" step="0.01" min="0" required defaultValue={editing?.price_per_liter ?? 0} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Joining date</Label>
              <Input name="joining_date" type="date" defaultValue={editing?.joining_date ?? todayISO()} />
            </div>
            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select name="status" defaultValue={editing?.status ?? "active"}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Address</Label>
            <Textarea name="address" rows={2} defaultValue={editing?.address ?? ""} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
