import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PageHeader, PageContent } from "@/components/page-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { formatINR, todayISO } from "@/lib/format";
import { Plus, Pencil, Trash2, Search } from "lucide-react";
import { invalidateAllAppData } from "@/lib/query-invalidation";
import { useOfflineList } from "@/hooks/useOfflineList";
import { repo } from "@/lib/offline/repositories";
import type { Customer, Product, ProductSale } from "@/lib/offline/types";

const products_repo = repo<Product>("products");
const product_sales_repo = repo<ProductSale>("product_sales");

export const Route = createFileRoute("/_authenticated/products")({
  component: ProductsPage,
});

function ProductsPage() {
  return (
    <>
      <PageHeader title="Products" description="Curd, ghee, paneer, and more" />
      <PageContent>
        <Tabs defaultValue="sell">
          <TabsList>
            <TabsTrigger value="sell">Sell to Customer</TabsTrigger>
            <TabsTrigger value="catalog">Product Catalog</TabsTrigger>
          </TabsList>
          <TabsContent value="sell"><SellTab /></TabsContent>
          <TabsContent value="catalog"><CatalogTab /></TabsContent>
        </Tabs>
      </PageContent>
    </>
  );
}

function SellTab() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [customerId, setCustomerId] = useState<string>("");
  const [productId, setProductId] = useState<string>("");
  const [saleDate, setSaleDate] = useState(todayISO());
  const [quantity, setQuantity] = useState<string>("");
  const [unitPrice, setUnitPrice] = useState<string>("");
  const [note, setNote] = useState("");

  const { data: customers = [] } = useOfflineList<Customer>("customers");
  const { data: productsAll = [] } = useOfflineList<Product>("products");
  const products = useMemo(() => productsAll.filter((p) => p.is_active), [productsAll]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return (customers as any[]).slice(0, 20);
    return (customers as any[]).filter((c) =>
      c.name.toLowerCase().includes(q) || (c.phone ?? "").toLowerCase().includes(q)
    ).slice(0, 20);
  }, [customers, search]);

  const selectedCustomer = (customers as any[]).find((c) => c.id === customerId);
  const selectedProduct = (products as any[]).find((p) => p.id === productId);

  function pickProduct(pid: string) {
    setProductId(pid);
    const p = (products as any[]).find((x) => x.id === pid);
    if (!p) return;
    setUnitPrice(String(p.price));
    // Curd default 500g
    if (/curd|dahi/i.test(p.name)) setQuantity("0.5");
    else setQuantity("");
  }

  const { data: salesAll = [] } = useOfflineList<ProductSale>("product_sales");
  const recent = useMemo(() => {
    if (!customerId) return [];
    return salesAll
      .filter((s) => s.customer_id === customerId)
      .sort((a, b) => b.sale_date.localeCompare(a.sale_date))
      .slice(0, 30);
  }, [salesAll, customerId]);
  const productById = useMemo(() => {
    const m: Record<string, Product> = {};
    productsAll.forEach((p) => { m[p.id] = p; });
    return m;
  }, [productsAll]);

  const save = useMutation({
    mutationFn: async () => {
      if (!customerId) throw new Error("Select a customer");
      if (!productId) throw new Error("Select a product");
      const q = Number(quantity);
      const p = Number(unitPrice);
      if (!Number.isFinite(q) || q <= 0) throw new Error("Enter quantity");
      if (!Number.isFinite(p) || p < 0) throw new Error("Enter price");
      await product_sales_repo.create({
        customer_id: customerId,
        product_id: productId,
        sale_date: saleDate,
        quantity: q,
        unit_price: p,
        amount: Number((q * p).toFixed(2)),
        note: note || null,
      });
    },
    onSuccess: () => {
      toast.success("Sale saved · will appear in monthly bill");
      setQuantity(""); setNote("");
      invalidateAllAppData(qc);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const totalPreview = (Number(quantity) || 0) * (Number(unitPrice) || 0);

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Card className="p-4 space-y-3">
        <div className="space-y-1.5">
          <Label>Search customer</Label>
          <div className="relative">
            <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Name or mobile number" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-8" />
          </div>
        </div>
        {!customerId && (
          <Card className="max-h-56 overflow-auto divide-y">
            {filtered.length === 0 && <div className="p-3 text-sm text-muted-foreground">No matches.</div>}
            {filtered.map((c: any) => (
              <button key={c.id} onClick={() => setCustomerId(c.id)} className="w-full text-left p-3 hover:bg-muted flex justify-between">
                <div>
                  <div className="font-medium">{c.name}</div>
                  <div className="text-xs text-muted-foreground">{c.phone || "—"}</div>
                </div>
                <span className="text-xs capitalize text-muted-foreground">{c.status}</span>
              </button>
            ))}
          </Card>
        )}
        {selectedCustomer && (
          <Card className="p-3 flex justify-between items-center bg-primary/5">
            <div>
              <div className="font-semibold">{selectedCustomer.name}</div>
              <div className="text-xs text-muted-foreground">{selectedCustomer.phone || "—"}</div>
            </div>
            <Button size="sm" variant="outline" onClick={() => { setCustomerId(""); setSearch(""); }}>Change</Button>
          </Card>
        )}

        {selectedCustomer && (
          <div className="space-y-3 pt-2 border-t">
            <div className="space-y-1.5">
              <Label>Product</Label>
              <div className="flex flex-wrap gap-2">
                {(products as any[]).map((p) => (
                  <button
                    key={p.id}
                    onClick={() => pickProduct(p.id)}
                    className={"px-3 py-1.5 rounded-md border text-sm " + (productId === p.id ? "bg-primary text-primary-foreground border-primary" : "bg-background hover:bg-muted")}
                  >
                    {p.name} · ₹{Number(p.price)}/{p.unit}
                  </button>
                ))}
                {(products as any[]).length === 0 && <span className="text-sm text-muted-foreground">Add products in the catalog tab first.</span>}
              </div>
            </div>

            {selectedProduct && (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1.5"><Label>Date</Label><Input type="date" value={saleDate} onChange={(e) => setSaleDate(e.target.value)} /></div>
                  <div className="space-y-1.5">
                    <Label>Qty ({selectedProduct.unit})</Label>
                    <Input type="number" step="0.01" min="0" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
                  </div>
                  <div className="space-y-1.5"><Label>Price/{selectedProduct.unit}</Label><Input type="number" step="0.01" min="0" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} /></div>
                </div>
                <div className="space-y-1.5"><Label>Note</Label><Input value={note} onChange={(e) => setNote(e.target.value)} /></div>
                <div className="flex justify-between items-center">
                  <div className="text-sm">Total: <b className="text-lg">{formatINR(totalPreview)}</b></div>
                  <Button disabled={save.isPending} onClick={() => save.mutate()}>Add product</Button>
                </div>
              </>
            )}
          </div>
        )}
      </Card>

      <Card className="p-0 overflow-hidden">
        <div className="p-3 border-b font-semibold">
          {selectedCustomer ? `${selectedCustomer.name}'s product history` : "Customer product history"}
        </div>
        <div className="divide-y max-h-[560px] overflow-auto">
          {!customerId && <div className="p-4 text-sm text-muted-foreground">Select a customer to see history.</div>}
          {customerId && recent.length === 0 && <div className="p-4 text-sm text-muted-foreground">No products yet.</div>}
          {(recent as ProductSale[]).map((s) => (
            <div key={s.id} className="p-3 flex justify-between">
              <div>
                <div className="font-medium">{productById[s.product_id]?.name} — {Number(s.quantity)} {productById[s.product_id]?.unit}</div>
                <div className="text-xs text-muted-foreground">{s.sale_date}{s.note ? ` · ${s.note}` : ""}</div>
              </div>
              <div className="font-bold">{formatINR(s.amount)}</div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

function CatalogTab() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);

  const { data: productsRaw = [] } = useOfflineList<Product>("products");
  const products = useMemo(() => [...productsRaw].sort((a, b) => a.name.localeCompare(b.name)), [productsRaw]);

  const save = useMutation({
    mutationFn: async (payload: any) => {
      if (editing) await products_repo.update(editing.id, payload);
      else await products_repo.create(payload);
    },
    onSuccess: () => { toast.success("Saved"); setOpen(false); invalidateAllAppData(qc); },
    onError: (e: any) => toast.error(e.message),
  });

  const del = useMutation({
    mutationFn: async (id: string) => { await products_repo.remove(id); },
    onSuccess: () => { toast.success("Deleted"); invalidateAllAppData(qc); },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button size="sm" onClick={() => { setEditing(null); setOpen(true); }}><Plus className="h-4 w-4 mr-1" />Add product</Button>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {products.map((p) => (
          <Card key={p.id} className="p-4 flex items-center justify-between">
            <div>
              <div className="font-semibold">{p.name}</div>
              <div className="text-sm text-muted-foreground">{formatINR(p.price)} / {p.unit}</div>
            </div>
            <div className="flex items-center gap-1">
              <Button size="icon" variant="ghost" onClick={() => { setEditing(p); setOpen(true); }}><Pencil className="h-4 w-4" /></Button>
              <AlertDialog>
                <AlertDialogTrigger asChild><Button size="icon" variant="ghost"><Trash2 className="h-4 w-4 text-destructive" /></Button></AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader><AlertDialogTitle>Delete {p.name}?</AlertDialogTitle></AlertDialogHeader>
                  <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => del.mutate(p.id)}>Delete</AlertDialogAction></AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </Card>
        ))}
        {products.length === 0 && <div className="col-span-full text-muted-foreground">No products yet. Common: Curd (kg), Ghee (kg), Paneer (kg).</div>}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{editing ? "Edit product" : "Add product"}</DialogTitle></DialogHeader>
          <form onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            save.mutate({
              name: String(fd.get("name")).trim(),
              unit: String(fd.get("unit")).trim() || "kg",
              price: Number(fd.get("price") || 0),
              is_active: true,
            });
          }} className="space-y-3">
            <div className="space-y-1.5"><Label>Name</Label><Input name="name" required defaultValue={editing?.name} placeholder="e.g. Curd, Ghee, Paneer" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label>Unit</Label><Input name="unit" defaultValue={editing?.unit ?? "kg"} placeholder="kg / g / L / piece" /></div>
              <div className="space-y-1.5"><Label>Default price</Label><Input name="price" type="number" step="0.01" min="0" required defaultValue={editing?.price ?? 0} /></div>
            </div>
            <DialogFooter><Button type="submit" disabled={save.isPending}>Save</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
