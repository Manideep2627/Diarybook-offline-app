import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PageHeader, PageContent } from "@/components/page-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { formatINR, formatQty, todayISO } from "@/lib/format";
import { Plus, Trash2, Search } from "lucide-react";
import { invalidateAllAppData } from "@/lib/query-invalidation";
import { useOfflineList } from "@/hooks/useOfflineList";
import { useBusinessSettings } from "@/hooks/useBusinessSettings";
import { repo } from "@/lib/offline/repositories";
import type { Supplier, MilkPurchase, MilkSale } from "@/lib/offline/types";

const milk_purchases_repo = repo<MilkPurchase>("milk_purchases");
const milk_sales_repo = repo<MilkSale>("milk_sales");

export const Route = createFileRoute("/_authenticated/purchases")({
  component: PurchasesPage,
});

function PurchasesPage() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [dateFilter, setDateFilter] = useState("");
  const [saleDate, setSaleDate] = useState(todayISO());
  const [saleQty, setSaleQty] = useState<string>("");

  const { data: business } = useBusinessSettings();
  const sellingPrice = Number(business?.default_selling_price ?? 100);

  const { data: suppliersRaw = [] } = useOfflineList<Supplier>("suppliers");
  const suppliers = useMemo(() => [...suppliersRaw].sort((a, b) => a.name.localeCompare(b.name)), [suppliersRaw]);
  const supplierById = useMemo(() => {
    const m: Record<string, Supplier> = {};
    suppliers.forEach((s) => { m[s.id] = s; });
    return m;
  }, [suppliers]);

  const { data: purchasesAll = [] } = useOfflineList<MilkPurchase>("milk_purchases");
  const purchases = useMemo(() => {
    let list = [...purchasesAll].sort((a, b) => b.purchase_date.localeCompare(a.purchase_date));
    if (dateFilter) list = list.filter((p) => p.purchase_date === dateFilter);
    return list.slice(0, 200);
  }, [purchasesAll, dateFilter]);

  const { data: salesAll = [] } = useOfflineList<MilkSale>("milk_sales");
  const sales = useMemo(() => {
    let list = [...salesAll].sort((a, b) => b.sale_date.localeCompare(a.sale_date));
    if (dateFilter) list = list.filter((s) => s.sale_date === dateFilter);
    return list.slice(0, 200);
  }, [salesAll, dateFilter]);

  const totalQty = purchases.reduce((s, r) => s + Number(r.quantity), 0);
  const totalAmt = purchases.reduce((s, r) => s + Number(r.total_amount), 0);
  const totalSoldQty = sales.reduce((s, r) => s + Number(r.quantity), 0);
  const totalSoldAmt = sales.reduce((s, r) => s + Number(r.amount), 0);
  const remainingMilk = totalQty - totalSoldQty;
  const tradingProfit = totalSoldAmt - totalAmt;

  const del = useMutation({
    mutationFn: async (id: string) => { await milk_purchases_repo.remove(id); },
    onSuccess: () => { toast.success("Deleted"); invalidateAllAppData(qc); },
  });

  const delSale = useMutation({
    mutationFn: async (id: string) => { await milk_sales_repo.remove(id); },
    onSuccess: () => { toast.success("Deleted"); invalidateAllAppData(qc); },
  });

  const saveSale = useMutation({
    mutationFn: async () => {
      const q = Number(saleQty);
      if (!Number.isFinite(q) || q <= 0) throw new Error("Enter quantity");
      // Never allow selling more milk than is currently available
      // (purchased - already sold).
      if (q > remainingMilk) {
        throw new Error(`Cannot sell more milk than available. Available Milk: ${formatQty(remainingMilk)}`);
      }
      const amount = Number((q * sellingPrice).toFixed(2));
      await milk_sales_repo.create({ sale_date: saleDate, quantity: q, amount, note: null });
    },
    onSuccess: () => { toast.success("Sale recorded"); setSaleQty(""); invalidateAllAppData(qc); },
    onError: (e: any) => toast.error(e.message),
  });

  const previewAmount = (Number(saleQty) || 0) * sellingPrice;

  return (
    <>
      <PageHeader
        title="Milk Trading"
        description="Purchases in, sales out — trading profit tracked separately"
        action={<Button size="sm" onClick={() => setOpen(true)}><Plus className="h-4 w-4 mr-1" />Add purchase</Button>}
      />
      <PageContent>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Card className="p-3"><div className="text-xs text-muted-foreground">Purchased</div><div className="font-bold">{formatQty(totalQty)}</div><div className="text-xs text-muted-foreground">{formatINR(totalAmt)}</div></Card>
          <Card className="p-3"><div className="text-xs text-muted-foreground">Sold</div><div className="font-bold">{formatQty(totalSoldQty)}</div><div className="text-xs text-muted-foreground">{formatINR(totalSoldAmt)}</div></Card>
          <Card className="p-3"><div className="text-xs text-muted-foreground">Remaining milk</div><div className={"font-bold " + (remainingMilk < 0 ? "text-destructive" : "")}>{formatQty(remainingMilk)}</div></Card>
          <Card className="p-3"><div className="text-xs text-muted-foreground">Trading profit</div><div className={"font-bold " + (tradingProfit >= 0 ? "text-success" : "text-destructive")}>{formatINR(tradingProfit)}</div></Card>
        </div>

        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="font-semibold">Record milk sold</div>
            <div className="text-xs text-muted-foreground">Rate: <b>₹{sellingPrice}/L</b> (change in Settings)</div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <div className="space-y-1.5"><Label>Date</Label><Input type="date" value={saleDate} onChange={(e) => setSaleDate(e.target.value)} /></div>
            <div className="space-y-1.5">
              <Label>Quantity (L)</Label>
              <Input type="number" step="0.01" min="0" value={saleQty} onChange={(e) => setSaleQty(e.target.value)} placeholder="e.g. 75" disabled={remainingMilk <= 0} />
            </div>
            <div className="space-y-1.5"><Label>Sales Amount (auto)</Label><Input readOnly value={formatINR(previewAmount)} className="bg-muted" /></div>
            <div className="flex items-end"><Button disabled={saveSale.isPending || remainingMilk <= 0} onClick={() => saveSale.mutate()} className="w-full">Save sale</Button></div>
          </div>
          <div className="text-xs text-muted-foreground">
            {remainingMilk <= 0
              ? "No milk available to sell. Record a purchase first."
              : `Available to sell: ${formatQty(remainingMilk)}`}
          </div>
        </Card>

        <Card className="p-3 flex flex-wrap items-center gap-2">
          <Label className="text-xs">Filter by date</Label>
          <Input type="date" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} className="h-8 w-auto" />
          {dateFilter && <Button size="sm" variant="ghost" onClick={() => setDateFilter("")}>Clear</Button>}
        </Card>

        <div className="grid gap-3 lg:grid-cols-2">
          <Card className="p-0 overflow-hidden">
            <div className="p-3 border-b font-semibold">Purchases</div>
            <div className="divide-y max-h-[400px] overflow-auto">
              {purchases.length === 0 && <div className="p-4 text-sm text-muted-foreground">No purchases.</div>}
              {purchases.map((p) => (
                <div key={p.id} className="p-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium">{supplierById[p.supplier_id]?.name}</div>
                    <div className="text-xs text-muted-foreground">{p.purchase_date} · {Number(p.quantity)} L × ₹{Number(p.price_per_liter)}</div>
                  </div>
                  <div className="text-right flex items-center gap-2">
                    <div className="font-bold">{formatINR(p.total_amount)}</div>
                    <AlertDialog>
                      <AlertDialogTrigger asChild><Button size="icon" variant="ghost"><Trash2 className="h-4 w-4 text-destructive" /></Button></AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader><AlertDialogTitle>Delete this purchase?</AlertDialogTitle></AlertDialogHeader>
                        <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => del.mutate(p.id)}>Delete</AlertDialogAction></AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card className="p-0 overflow-hidden">
            <div className="p-3 border-b font-semibold">Sales</div>
            <div className="divide-y max-h-[400px] overflow-auto">
              {sales.length === 0 && <div className="p-4 text-sm text-muted-foreground">No sales recorded.</div>}
              {sales.map((s) => (
                <div key={s.id} className="p-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium">{Number(s.quantity)} L sold</div>
                    <div className="text-xs text-muted-foreground">{s.sale_date}</div>
                  </div>
                  <div className="text-right flex items-center gap-2">
                    <div className="font-bold">{formatINR(s.amount)}</div>
                    <Button size="icon" variant="ghost" onClick={() => delSale.mutate(s.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </PageContent>


      <PurchaseDialog open={open} onOpenChange={setOpen} suppliers={suppliers as any[]} onSaved={() => invalidateAllAppData(qc)} />
    </>
  );
}

function PurchaseDialog({ open, onOpenChange, suppliers, onSaved }: any) {
  const [search, setSearch] = useState("");
  const [supplierId, setSupplierId] = useState<string>("");
  const [qty, setQty] = useState(0);
  const [price, setPrice] = useState(0);
  const total = qty * price;

  const filteredSuppliers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = suppliers as any[];
    if (!q) return list.slice(0, 20);
    return list.filter((s) => (s.name ?? "").toLowerCase().includes(q)).slice(0, 20);
  }, [suppliers, search]);

  const selectedSupplier = (suppliers as any[]).find((s) => s.id === supplierId);

  function reset() {
    setSearch("");
    setSupplierId("");
    setQty(0);
    setPrice(0);
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!supplierId) return toast.error("Search and select a supplier");
    const fd = new FormData(e.currentTarget);
    try {
      await milk_purchases_repo.create({
        supplier_id: supplierId,
        purchase_date: String(fd.get("purchase_date") || todayISO()),
        quantity: qty,
        price_per_liter: price,
        total_amount: Number(total.toFixed(2)),
        note: String(fd.get("note") ?? "") || null,
      });
    } catch (err: any) {
      return toast.error(err.message);
    }
    toast.success("Purchase recorded");
    reset();
    onOpenChange(false);
    onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) reset(); onOpenChange(v); }}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Add milk purchase</DialogTitle></DialogHeader>
        <form onSubmit={onSubmit} className="space-y-3">
          <div className="space-y-1.5">
            <Label>Supplier</Label>
            {!selectedSupplier && (
              <>
                <div className="relative">
                  <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Search supplier by name…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="pl-8"
                    autoFocus
                  />
                </div>
                <Card className="max-h-48 overflow-auto divide-y">
                  {filteredSuppliers.length === 0 && (
                    <div className="p-3 text-sm text-muted-foreground">No suppliers found.</div>
                  )}
                  {filteredSuppliers.map((s: any) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSupplierId(s.id)}
                      className="w-full text-left p-3 hover:bg-muted"
                    >
                      <div className="font-medium">{s.name}</div>
                    </button>
                  ))}
                </Card>
              </>
            )}
            {selectedSupplier && (
              <Card className="p-3 flex justify-between items-center bg-primary/5">
                <div className="font-semibold">{selectedSupplier.name}</div>
                <Button type="button" size="sm" variant="outline" onClick={() => { setSupplierId(""); setSearch(""); }}>Change</Button>
              </Card>
            )}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1.5"><Label>Date</Label><Input name="purchase_date" type="date" defaultValue={todayISO()} /></div>
            <div className="space-y-1.5"><Label>Qty (L)</Label><Input type="number" step="0.01" min="0" required onChange={(e) => setQty(Number(e.target.value || 0))} /></div>
            <div className="space-y-1.5"><Label>Rate</Label><Input type="number" step="0.01" min="0" required onChange={(e) => setPrice(Number(e.target.value || 0))} /></div>
          </div>
          <div className="text-sm">Total: <b>{formatINR(total)}</b></div>
          <div className="space-y-1.5"><Label>Note</Label><Input name="note" /></div>
          <DialogFooter><Button type="submit" disabled={!selectedSupplier}>Save</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
