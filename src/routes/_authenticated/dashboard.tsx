import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";
import { PageHeader, PageContent } from "@/components/page-shell";
import { Card } from "@/components/ui/card";
import { formatINR, formatQty, todayISO, monthKey, toLocalISO } from "@/lib/format";
import {
  IndianRupee, TrendingUp, Wallet, Clock, AlertCircle, Users, UserSquare2, LineChart as LineIcon,
} from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip, LineChart, Line, CartesianGrid } from "recharts";
import { useOfflineList } from "@/hooks/useOfflineList";
import { calculateOutstanding } from "@/lib/billing-engine";
import type {
  ProductSale, MilkPurchase, Expense, MonthlyBill, Customer, Employee, Payment, MilkSale,
} from "@/lib/offline/types";

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: Dashboard,
});

function useDashboard() {
  const { data: productSales = [], isLoading: l1 } = useOfflineList<ProductSale>("product_sales");
  const { data: milkPurchases = [], isLoading: l2 } = useOfflineList<MilkPurchase>("milk_purchases");
  const { data: expenses = [], isLoading: l3 } = useOfflineList<Expense>("expenses");
  const { data: bills = [], isLoading: l4 } = useOfflineList<MonthlyBill>("monthly_bills");
  const { data: customers = [], isLoading: l5 } = useOfflineList<Customer>("customers");
  const { data: employees = [], isLoading: l6 } = useOfflineList<Employee>("employees");
  const { data: payments = [], isLoading: l7 } = useOfflineList<Payment>("payments");
  const { data: milkSales = [], isLoading: l8 } = useOfflineList<MilkSale>("milk_sales");

  const isLoading = l1 || l2 || l3 || l4 || l5 || l6 || l7 || l8;

  const data = useMemo(() => {
    const today = todayISO();
    const mStart = monthKey(new Date());
    const last30 = toLocalISO(new Date(Date.now() - 29 * 86400000));

    const salesToday = productSales.filter((r) => r.sale_date === today);
    const purchasesToday = milkPurchases.filter((r) => r.purchase_date === today);
    const expensesToday = expenses.filter((r) => r.expense_date === today);
    const expensesMonth = expenses.filter((r) => r.expense_date >= mStart);
    const salesMonth = productSales.filter((r) => r.sale_date >= mStart);
    const purchasesMonth = milkPurchases.filter((r) => r.purchase_date >= mStart);
    const paymentsToday = payments.filter((r) => r.payment_date === today);

    const milkSalesToday = milkSales.filter((r) => r.sale_date === today);
    const milkSalesMonth = milkSales.filter((r) => r.sale_date >= mStart);
    const dailyMilkSales = milkSales.filter((r) => r.sale_date >= last30);

    const dailySales = productSales.filter((r) => r.sale_date >= last30);
    const dailyExpenses = expenses.filter((r) => r.expense_date >= last30);
    const dailyPurchases = milkPurchases.filter((r) => r.purchase_date >= last30);
    const dailyPayments = payments.filter((r) => r.payment_date >= last30);

    const todayMilkSalesRevenue = milkSalesToday.reduce((s, r) => s + Number(r.amount), 0);
    const todayRevenue =
      salesToday.reduce((s, r) => s + Number(r.amount), 0) +
      paymentsToday.reduce((s, r) => s + Number(r.amount), 0) +
      todayMilkSalesRevenue;

    const todayPurchase = purchasesToday.reduce((s, r) => s + Number(r.total_amount), 0);
    const todayTradingProfit = todayMilkSalesRevenue - todayPurchase;
    const todayExpenses = expensesToday.reduce((s, r) => s + Number(r.amount), 0);

    // Same reasoning as the Billing page: a deleted customer's already-
    // generated bill stays in the database as history, but must stop
    // contributing to current totals — nothing previously excluded it.
    const activeCustomerIds = new Set(customers.map((c) => c.id));
    const activeBills = bills.filter((b) => activeCustomerIds.has(b.customer_id));
    const outstanding = calculateOutstanding(activeBills, mStart);
    const pendingPayments = outstanding.totalOutstanding;

    const monthRevenue =
      salesMonth.reduce((s, r) => s + Number(r.amount), 0) +
      milkSalesMonth.reduce((s, r) => s + Number(r.amount), 0);
    const monthExpenses = expensesMonth.reduce((s, r) => s + Number(r.amount), 0);
    const monthPurchase = purchasesMonth.reduce((s, r) => s + Number(r.total_amount), 0);
    const monthProfit = monthRevenue - monthPurchase - monthExpenses;

    function series(rows: { amount: number; date: string }[]) {
      const map = new Map<string, number>();
      rows.forEach((r) => map.set(r.date, (map.get(r.date) ?? 0) + Number(r.amount)));
      const arr: { date: string; value: number }[] = [];
      for (let i = 29; i >= 0; i--) {
        const d = toLocalISO(new Date(Date.now() - i * 86400000));
        arr.push({ date: d.slice(5), value: map.get(d) ?? 0 });
      }
      return arr;
    }

    const revenueChart = series(
      dailySales.map((r) => ({ amount: Number(r.amount), date: r.sale_date }))
        .concat(dailyPayments.map((r) => ({ amount: Number(r.amount), date: r.payment_date })))
        .concat(dailyMilkSales.map((r) => ({ amount: Number(r.amount), date: r.sale_date }))),
    );
    const expenseChart = series(dailyExpenses.map((r) => ({ amount: Number(r.amount), date: r.expense_date })));
    const collectionChart = series(dailyPayments.map((r) => ({ amount: Number(r.amount), date: r.payment_date })));
    const purchaseChart = series(dailyPurchases.map((r) => ({ amount: Number(r.quantity), date: r.purchase_date })));

    return {
      todayRevenue, todayTradingProfit, todayExpenses, pendingPayments,
      previousDues: outstanding.previousDues,
      totalCustomers: customers.filter((c) => c.status === "active").length,
      totalEmployees: employees.filter((e) => e.status === "active").length,
      monthRevenue, monthExpenses, monthProfit,
      revenueChart, expenseChart, collectionChart, purchaseChart,
    };
  }, [productSales, milkPurchases, expenses, bills, customers, employees, payments, milkSales]);

  return { data, isLoading };
}

function Stat({ icon: Icon, label, value, tint }: { icon: any; label: string; value: string; tint: string }) {
  return (
    <Card className="p-3 sm:p-4 h-full">
      <div className="flex items-start gap-3">
        <div className={"grid h-10 w-10 place-items-center rounded-xl shrink-0 " + tint}>
          <Icon className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs text-muted-foreground leading-snug break-words">{label}</div>
          <div className="text-lg font-bold truncate mt-0.5">{value}</div>
        </div>
      </div>
    </Card>
  );
}

function ChartCard({ title, children, icon: Icon }: any) {
  return (
    <Card className="p-4 min-w-0">
      <div className="flex items-center gap-2 mb-3 min-w-0">
        <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
        <h3 className="font-semibold truncate">{title}</h3>
      </div>
      <div className="h-56 min-w-0">{children}</div>
    </Card>
  );
}

function Dashboard() {
  const { data, isLoading } = useDashboard();

  return (
    <>
      <PageHeader title="Dashboard" description="Overview of today and this month" />
      <PageContent>
        {isLoading || !data ? (
          <div className="text-muted-foreground">Loading…</div>
        ) : (
          <>
            <div className="grid grid-cols-2 max-[360px]:grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
              <Stat icon={IndianRupee} label="Today's Revenue" value={formatINR(data.todayRevenue)} tint="bg-primary/10 text-primary" />
              <Stat icon={TrendingUp} label="Milk Trading Profit (Today)" value={formatINR(data.todayTradingProfit)} tint="bg-success/10 text-success" />
              <Stat icon={Wallet} label="Today's Expenses" value={formatINR(data.todayExpenses)} tint="bg-warning/15 text-warning-foreground" />
              <Stat icon={Clock} label="Pending Payments" value={formatINR(data.pendingPayments)} tint="bg-destructive/10 text-destructive" />
              <Stat icon={AlertCircle} label="Previous Dues" value={formatINR(data.previousDues)} tint="bg-destructive/10 text-destructive" />
              <Stat icon={Users} label="Total Customers" value={String(data.totalCustomers)} tint="bg-chart-4/15 text-chart-4" />
              <Stat icon={UserSquare2} label="Total Employees" value={String(data.totalEmployees)} tint="bg-chart-5/15 text-chart-5" />
              <Stat icon={IndianRupee} label="Monthly Revenue" value={formatINR(data.monthRevenue)} tint="bg-primary/10 text-primary" />
              <Stat icon={Wallet} label="Monthly Expenses" value={formatINR(data.monthExpenses)} tint="bg-warning/15 text-warning-foreground" />
              <Stat icon={TrendingUp} label="Monthly Profit" value={formatINR(data.monthProfit)} tint="bg-success/10 text-success" />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <ChartCard title="Revenue (30 days)" icon={LineIcon}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.revenueChart} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                    <XAxis dataKey="date" fontSize={10} tickMargin={6} interval="preserveStartEnd" minTickGap={20} />
                    <YAxis fontSize={10} width={34} tickMargin={2} />
                    <Tooltip formatter={(v: number) => formatINR(v)} />
                    <Line type="monotone" dataKey="value" stroke="var(--color-chart-1)" strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </ChartCard>
              <ChartCard title="Expenses (30 days)" icon={LineIcon}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.expenseChart} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                    <XAxis dataKey="date" fontSize={10} tickMargin={6} interval="preserveStartEnd" minTickGap={20} />
                    <YAxis fontSize={10} width={34} tickMargin={2} />
                    <Tooltip formatter={(v: number) => formatINR(v)} />
                    <Bar dataKey="value" fill="var(--color-chart-2)" radius={[4,4,0,0]} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartCard>
              <ChartCard title="Collections (30 days)" icon={LineIcon}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.collectionChart} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                    <XAxis dataKey="date" fontSize={10} tickMargin={6} interval="preserveStartEnd" minTickGap={20} />
                    <YAxis fontSize={10} width={34} tickMargin={2} />
                    <Tooltip formatter={(v: number) => formatINR(v)} />
                    <Line type="monotone" dataKey="value" stroke="var(--color-chart-3)" strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </ChartCard>
              <ChartCard title="Milk Purchased (30 days, L)" icon={LineIcon}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.purchaseChart} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                    <XAxis dataKey="date" fontSize={10} tickMargin={6} interval="preserveStartEnd" minTickGap={20} />
                    <YAxis fontSize={10} width={34} tickMargin={2} />
                    <Tooltip formatter={(v: number) => formatQty(v)} />
                    <Bar dataKey="value" fill="var(--color-chart-4)" radius={[4,4,0,0]} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartCard>
            </div>
          </>
        )}
      </PageContent>
    </>
  );
}
