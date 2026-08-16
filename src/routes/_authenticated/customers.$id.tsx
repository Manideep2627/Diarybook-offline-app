import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { PageHeader, PageContent } from "@/components/page-shell";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { formatINR, monthKey } from "@/lib/format";
import { calculateOutstanding } from "@/lib/billing-engine";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useOfflineList } from "@/hooks/useOfflineList";
import type {
  Customer, MonthlyBill, Payment, ProductSale, Product, DailyQuantity, CustomerHoliday,
} from "@/lib/offline/types";

export const Route = createFileRoute("/_authenticated/customers/$id")({
  component: CustomerLedger,
});

function CustomerLedger() {
  const { id } = Route.useParams();

  const { data: customers = [] } = useOfflineList<Customer>("customers");
  const { data: billsAll = [] } = useOfflineList<MonthlyBill>("monthly_bills");
  const { data: paymentsAll = [] } = useOfflineList<Payment>("payments");
  const { data: salesAll = [] } = useOfflineList<ProductSale>("product_sales");
  const { data: products = [] } = useOfflineList<Product>("products");
  const { data: deliveriesAll = [] } = useOfflineList<DailyQuantity>("daily_quantities");
  const { data: holidaysAll = [] } = useOfflineList<CustomerHoliday>("customer_holidays");

  const c = customers.find((x) => x.id === id);
  const productById = useMemo(() => {
    const m: Record<string, Product> = {};
    products.forEach((p) => { m[p.id] = p; });
    return m;
  }, [products]);

  const bills = useMemo(
    () => billsAll.filter((b) => b.customer_id === id).sort((a, b) => b.bill_month.localeCompare(a.bill_month)),
    [billsAll, id],
  );
  const payments = useMemo(
    () => paymentsAll.filter((p) => p.customer_id === id).sort((a, b) => b.payment_date.localeCompare(a.payment_date)),
    [paymentsAll, id],
  );
  const sales = useMemo(
    () => salesAll.filter((s) => s.customer_id === id).sort((a, b) => b.sale_date.localeCompare(a.sale_date)).slice(0, 100),
    [salesAll, id],
  );
  const deliveries = useMemo(
    () => deliveriesAll.filter((d) => d.customer_id === id).sort((a, b) => b.entry_date.localeCompare(a.entry_date)).slice(0, 60),
    [deliveriesAll, id],
  );
  const holidays = useMemo(
    () => holidaysAll.filter((h) => h.customer_id === id).sort((a, b) => b.holiday_date.localeCompare(a.holiday_date)).slice(0, 60),
    [holidaysAll, id],
  );

  if (!c) return <div className="p-6 text-muted-foreground">Loading…</div>;
  // Outstanding uses only this customer's single most recent bill (see
  // calculateOutstanding) — the bill list below still shows every bill,
  // including future ones generated in advance.
  const mStart = monthKey(new Date());
  const outstanding = calculateOutstanding(bills, mStart).totalOutstanding;

  return (
    <>
      <PageHeader
        title={c.name}
        description={c.phone ? c.phone : "Customer ledger"}
        action={
          <Link to="/customers"><Button variant="outline" size="sm"><ArrowLeft className="h-4 w-4 mr-1" />Back</Button></Link>
        }
      />
      <PageContent>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Card className="p-3"><div className="text-xs text-muted-foreground">Default qty</div><div className="font-bold">{Number(c.default_quantity)} L</div></Card>
          <Card className="p-3"><div className="text-xs text-muted-foreground">Rate</div><div className="font-bold">₹{Number(c.price_per_liter)}/L</div></Card>
          <Card className="p-3"><div className="text-xs text-muted-foreground">Milk type</div><div className="font-bold capitalize">{c.milk_type}</div></Card>
          <Card className="p-3"><div className="text-xs text-muted-foreground">Outstanding</div><div className={"font-bold " + (outstanding > 0 ? "text-destructive" : "text-success")}>{formatINR(outstanding)}</div></Card>
        </div>

        <Tabs defaultValue="bills">
          <TabsList>
            <TabsTrigger value="bills">Bills</TabsTrigger>
            <TabsTrigger value="payments">Payments</TabsTrigger>
            <TabsTrigger value="products">Products</TabsTrigger>
            <TabsTrigger value="deliveries">Deliveries</TabsTrigger>
            <TabsTrigger value="holidays">Holidays</TabsTrigger>
          </TabsList>
          <TabsContent value="bills">
            <Card className="divide-y">
              {bills.length === 0 && <div className="p-4 text-sm text-muted-foreground">No bills yet.</div>}
              {bills.map((b) => (
                <div key={b.id} className="p-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium">{new Date(b.bill_month).toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</div>
                    <div className="text-xs text-muted-foreground">Milk {formatINR(b.milk_amount)} · Products {formatINR(b.product_amount)} · Prev {formatINR(b.previous_due)}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold">{formatINR(b.total_amount)}</div>
                    <div className="text-xs">Paid {formatINR(b.paid_amount)} · <span className="capitalize">{b.status}</span></div>
                  </div>
                </div>
              ))}
            </Card>
          </TabsContent>
          <TabsContent value="payments">
            <Card className="divide-y">
              {payments.length === 0 && <div className="p-4 text-sm text-muted-foreground">No payments yet.</div>}
              {payments.map((p) => (
                <div key={p.id} className="p-3 flex items-center justify-between">
                  <div>
                    <div className="font-medium">{p.payment_date}</div>
                    <div className="text-xs text-muted-foreground">{p.method}{p.note ? " · " + p.note : ""}</div>
                  </div>
                  <div className="font-bold text-success">{formatINR(p.amount)}</div>
                </div>
              ))}
            </Card>
          </TabsContent>
          <TabsContent value="products">
            <Card className="divide-y">
              {sales.length === 0 && <div className="p-4 text-sm text-muted-foreground">No product sales.</div>}
              {sales.map((s) => (
                <div key={s.id} className="p-3 flex items-center justify-between">
                  <div>
                    <div className="font-medium">{productById[s.product_id]?.name ?? "Product"}</div>
                    <div className="text-xs text-muted-foreground">{s.sale_date} · {Number(s.quantity)} {productById[s.product_id]?.unit}</div>
                  </div>
                  <div className="font-bold">{formatINR(s.amount)}</div>
                </div>
              ))}
            </Card>
          </TabsContent>
          <TabsContent value="deliveries">
            <Card className="divide-y">
              {deliveries.length === 0 && <div className="p-4 text-sm text-muted-foreground">No custom quantities recorded.</div>}
              {deliveries.map((d) => (
                <div key={d.id} className="p-3 flex items-center justify-between">
                  <div className="font-medium">{d.entry_date}</div>
                  <div>{Number(d.quantity)} L</div>
                </div>
              ))}
            </Card>
          </TabsContent>
          <TabsContent value="holidays">
            <Card className="divide-y">
              {holidays.length === 0 && <div className="p-4 text-sm text-muted-foreground">No holidays recorded.</div>}
              {holidays.map((h) => (
                <div key={h.id} className="p-3">{h.holiday_date}</div>
              ))}
            </Card>
          </TabsContent>
        </Tabs>
      </PageContent>
    </>
  );
}
