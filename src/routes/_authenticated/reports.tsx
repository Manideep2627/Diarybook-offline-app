import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { PageHeader, PageContent } from "@/components/page-shell";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { formatINR, formatQty, todayISO } from "@/lib/format";
import { useOfflineList } from "@/hooks/useOfflineList";
import type { ProductSale, MilkPurchase, Expense, Payment, MonthlyBill, MilkSale } from "@/lib/offline/types";

export const Route = createFileRoute("/_authenticated/reports")({
  component: ReportsPage,
});

function ReportsPage() {
  return (
    <>
      <PageHeader title="Reports" description="Daily, monthly and milk trading" />
      <PageContent>
        <Tabs defaultValue="daily">
          <TabsList>
            <TabsTrigger value="daily">Daily</TabsTrigger>
            <TabsTrigger value="monthly">Monthly</TabsTrigger>
            <TabsTrigger value="trading">Milk Trading</TabsTrigger>
          </TabsList>
          <TabsContent value="daily"><Daily /></TabsContent>
          <TabsContent value="monthly"><Monthly /></TabsContent>
          <TabsContent value="trading"><Trading /></TabsContent>
        </Tabs>
      </PageContent>
    </>
  );
}

function monthRange(month: string) {
  const start = month + "-01";
  const d = new Date(start);
  const end = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()).padStart(2, "0")}`;
  return { start, end };
}

function Daily() {
  const [date, setDate] = useState(todayISO());
  const { data: sales = [] } = useOfflineList<ProductSale>("product_sales");
  const { data: purchases = [] } = useOfflineList<MilkPurchase>("milk_purchases");
  const { data: expenses = [] } = useOfflineList<Expense>("expenses");
  const { data: payments = [] } = useOfflineList<Payment>("payments");

  const data = useMemo(() => {
    const daySales = sales.filter((r) => r.sale_date === date);
    const dayPurchases = purchases.filter((r) => r.purchase_date === date);
    const dayExpenses = expenses.filter((r) => r.expense_date === date);
    const dayPayments = payments.filter((r) => r.payment_date === date);
    return {
      productRev: daySales.reduce((s, r) => s + Number(r.amount), 0),
      pQty: dayPurchases.reduce((s, r) => s + Number(r.quantity), 0),
      pCost: dayPurchases.reduce((s, r) => s + Number(r.total_amount), 0),
      exp: dayExpenses.reduce((s, r) => s + Number(r.amount), 0),
      collection: dayPayments.reduce((s, r) => s + Number(r.amount), 0),
    };
  }, [sales, purchases, expenses, payments, date]);

  return (
    <div className="space-y-3">
      <Card className="p-4 flex items-end gap-3"><div className="space-y-1.5"><Label>Date</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-auto" /></div></Card>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        <Card className="p-3"><div className="text-xs text-muted-foreground">Product revenue</div><div className="font-bold">{formatINR(data.productRev)}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">Collection</div><div className="font-bold text-success">{formatINR(data.collection)}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">Expenses</div><div className="font-bold text-destructive">{formatINR(data.exp)}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">Milk purchased</div><div className="font-bold">{formatQty(data.pQty)}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">Purchase cost</div><div className="font-bold">{formatINR(data.pCost)}</div></Card>
      </div>
    </div>
  );
}

function Monthly() {
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const { data: sales = [] } = useOfflineList<ProductSale>("product_sales");
  const { data: purchases = [] } = useOfflineList<MilkPurchase>("milk_purchases");
  const { data: expenses = [] } = useOfflineList<Expense>("expenses");
  const { data: payments = [] } = useOfflineList<Payment>("payments");
  const { data: allBills = [] } = useOfflineList<MonthlyBill>("monthly_bills");

  const data = useMemo(() => {
    const { start, end } = monthRange(month);
    const mSales = sales.filter((r) => r.sale_date >= start && r.sale_date <= end);
    const mPurchases = purchases.filter((r) => r.purchase_date >= start && r.purchase_date <= end);
    const mExpenses = expenses.filter((r) => r.expense_date >= start && r.expense_date <= end);
    const mPayments = payments.filter((r) => r.payment_date >= start && r.payment_date <= end);
    const bills = allBills.filter((r) => r.bill_month === start);

    return {
      productRev: mSales.reduce((s, r) => s + Number(r.amount), 0),
      pQty: mPurchases.reduce((s, r) => s + Number(r.quantity), 0),
      pCost: mPurchases.reduce((s, r) => s + Number(r.total_amount), 0),
      exp: mExpenses.reduce((s, r) => s + Number(r.amount), 0),
      collection: mPayments.reduce((s, r) => s + Number(r.amount), 0),
      billed: bills.reduce((s, r) => s + Number(r.total_amount), 0),
      paid: bills.reduce((s, r) => s + Number(r.paid_amount), 0),
      prevDues: bills.reduce((s, r) => s + Number(r.previous_due), 0),
      prodBilled: bills.reduce((s, r) => s + Number(r.product_amount), 0),
    };
  }, [sales, purchases, expenses, payments, allBills, month]);

  return (
    <div className="space-y-3">
      <Card className="p-4 flex items-end gap-3"><div className="space-y-1.5"><Label>Month</Label><Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-auto" /></div></Card>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        <Card className="p-3"><div className="text-xs text-muted-foreground">Total billed</div><div className="font-bold">{formatINR(data.billed)}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">Customer payments</div><div className="font-bold text-success">{formatINR(data.paid)}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">Previous dues</div><div className="font-bold">{formatINR(data.prevDues)}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">Product sales</div><div className="font-bold">{formatINR(data.productRev)}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">Expenses</div><div className="font-bold text-destructive">{formatINR(data.exp)}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">Milk purchased</div><div className="font-bold">{formatQty(data.pQty)}</div></Card>
      </div>
    </div>
  );
}

function Trading() {
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const { data: purchases = [] } = useOfflineList<MilkPurchase>("milk_purchases");
  const { data: allSales = [] } = useOfflineList<MilkSale>("milk_sales");

  const data = useMemo(() => {
    const { start, end } = monthRange(month);
    const mPurchases = purchases.filter((r) => r.purchase_date >= start && r.purchase_date <= end);
    const mSales = allSales.filter((r) => r.sale_date >= start && r.sale_date <= end);
    const pQty = mPurchases.reduce((s, r) => s + Number(r.quantity), 0);
    const pCost = mPurchases.reduce((s, r) => s + Number(r.total_amount), 0);
    const sQty = mSales.reduce((s, r) => s + Number(r.quantity), 0);
    const sRev = mSales.reduce((s, r) => s + Number(r.amount), 0);
    return { pQty, pCost, sQty, sRev, profit: sRev - pCost };
  }, [purchases, allSales, month]);

  return (
    <div className="space-y-3">
      <Card className="p-4 flex items-end gap-3"><div className="space-y-1.5"><Label>Month</Label><Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-auto" /></div></Card>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        <Card className="p-3"><div className="text-xs text-muted-foreground">Milk purchased</div><div className="font-bold">{formatQty(data.pQty)}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">Purchase cost</div><div className="font-bold">{formatINR(data.pCost)}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">Milk sold</div><div className="font-bold">{formatQty(data.sQty)}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">Milk revenue</div><div className="font-bold">{formatINR(data.sRev)}</div></Card>
        <Card className="p-3 bg-primary/5"><div className="text-xs text-muted-foreground">Milk Trading Profit</div><div className="font-bold text-primary">{formatINR(data.profit)}</div></Card>
      </div>
      <div className="text-xs text-muted-foreground">Milk trading profit is independent of branch expenses.</div>
    </div>
  );
}
