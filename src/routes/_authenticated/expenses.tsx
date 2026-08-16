import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PageHeader, PageContent } from "@/components/page-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { formatINR, todayISO } from "@/lib/format";
import { Plus, Trash2 } from "lucide-react";
import { invalidateAllAppData } from "@/lib/query-invalidation";
import { useOfflineList } from "@/hooks/useOfflineList";
import { repo } from "@/lib/offline/repositories";
import type { Expense, ExpenseCategory } from "@/lib/offline/types";

const expenses_repo = repo<Expense>("expenses");
const exp_cats_repo = repo<ExpenseCategory>("expense_categories");

export const Route = createFileRoute("/_authenticated/expenses")({
  component: ExpensesPage,
});

function ExpensesPage() {
  return (
    <>
      <PageHeader title="Expenses" description="Track branch expenses by category" />
      <PageContent>
        <Tabs defaultValue="entries">
          <TabsList>
            <TabsTrigger value="entries">Entries</TabsTrigger>
            <TabsTrigger value="categories">Categories</TabsTrigger>
          </TabsList>
          <TabsContent value="entries"><Entries /></TabsContent>
          <TabsContent value="categories"><Categories /></TabsContent>
        </Tabs>
      </PageContent>
    </>
  );
}

function Entries() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(todayISO().slice(0, 7));

  const { data: cats = [] } = useOfflineList<ExpenseCategory>("expense_categories");
  const catsSorted = useMemo(() => [...cats].sort((a, b) => a.name.localeCompare(b.name)), [cats]);
  const catNameById = useMemo(() => {
    const m: Record<string, string> = {};
    cats.forEach((c) => { m[c.id] = c.name; });
    return m;
  }, [cats]);

  const { data: expensesAll = [] } = useOfflineList<Expense>("expenses");
  const expenses = useMemo(() => {
    const start = month + "-01";
    const d = new Date(start);
    const end = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()).padStart(2, "0")}`;
    return expensesAll
      .filter((e) => e.expense_date >= start && e.expense_date <= end)
      .sort((a, b) => b.expense_date.localeCompare(a.expense_date));
  }, [expensesAll, month]);

  const total = expenses.reduce((s, r) => s + Number(r.amount), 0);
  const byCat: Record<string, number> = {};
  expenses.forEach((e) => {
    const k = (e.category_id && catNameById[e.category_id]) || "Uncategorized";
    byCat[k] = (byCat[k] ?? 0) + Number(e.amount);
  });

  const del = useMutation({
    mutationFn: async (id: string) => { await expenses_repo.remove(id); },
    onSuccess: () => { toast.success("Deleted"); invalidateAllAppData(qc); },
  });

  return (
    <div className="space-y-3">
      <Card className="p-4 flex flex-wrap items-end gap-3">
        <div className="space-y-1.5"><Label>Month</Label><Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-auto" /></div>
        <div className="flex-1" />
        <Button onClick={() => setOpen(true)}><Plus className="h-4 w-4 mr-1" />Add expense</Button>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <Card className="p-3"><div className="text-xs text-muted-foreground">Monthly total</div><div className="font-bold text-lg">{formatINR(total)}</div></Card>
        <Card className="p-3 md:col-span-2">
          <div className="text-xs text-muted-foreground mb-1">By category</div>
          <div className="flex flex-wrap gap-2 text-sm">
            {Object.entries(byCat).map(([k, v]) => <span key={k} className="rounded-full bg-secondary px-2 py-1">{k}: {formatINR(v)}</span>)}
            {Object.keys(byCat).length === 0 && <span className="text-muted-foreground">No data</span>}
          </div>
        </Card>
      </div>

      <Card className="divide-y">
        {expenses.length === 0 && <div className="p-4 text-sm text-muted-foreground">No expenses this month.</div>}
        {expenses.map((e) => (
          <div key={e.id} className="p-3 flex items-center justify-between">
            <div>
              <div className="font-medium">{(e.category_id && catNameById[e.category_id]) || "Uncategorized"}</div>
              <div className="text-xs text-muted-foreground">{e.expense_date}{e.remark ? " · " + e.remark : ""}</div>
            </div>
            <div className="flex items-center gap-2">
              <div className="font-bold">{formatINR(e.amount)}</div>
              <AlertDialog>
                <AlertDialogTrigger asChild><Button size="icon" variant="ghost"><Trash2 className="h-4 w-4 text-destructive" /></Button></AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader><AlertDialogTitle>Delete expense?</AlertDialogTitle></AlertDialogHeader>
                  <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => del.mutate(e.id)}>Delete</AlertDialogAction></AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </div>
        ))}
      </Card>

      <ExpenseDialog open={open} onOpenChange={setOpen} categories={catsSorted} onSaved={() => invalidateAllAppData(qc)} />
    </div>
  );
}

function ExpenseDialog({ open, onOpenChange, categories, onSaved }: any) {
  const [catId, setCatId] = useState("");
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      await expenses_repo.create({
        category_id: catId || null,
        expense_date: String(fd.get("expense_date") || todayISO()),
        amount: Number(fd.get("amount") || 0),
        remark: String(fd.get("remark") ?? "") || null,
      });
    } catch (err: any) {
      return toast.error(err.message);
    }
    toast.success("Expense added");
    onOpenChange(false);
    onSaved();
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Add expense</DialogTitle></DialogHeader>
        <form onSubmit={onSubmit} className="space-y-3">
          <div className="space-y-1.5"><Label>Category</Label>
            <Select value={catId} onValueChange={setCatId}>
              <SelectTrigger><SelectValue placeholder="Select category" /></SelectTrigger>
              <SelectContent>{categories.map((c: any) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Date</Label><Input name="expense_date" type="date" defaultValue={todayISO()} /></div>
            <div className="space-y-1.5"><Label>Amount</Label><Input name="amount" type="number" step="0.01" min="0" required /></div>
          </div>
          <div className="space-y-1.5"><Label>Remark</Label><Input name="remark" /></div>
          <DialogFooter><Button type="submit">Save</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Categories() {
  const qc = useQueryClient();
  const { data: catsRaw = [] } = useOfflineList<ExpenseCategory>("expense_categories");
  const cats = useMemo(() => [...catsRaw].sort((a, b) => a.name.localeCompare(b.name)), [catsRaw]);
  const add = useMutation({
    mutationFn: async (name: string) => {
      await exp_cats_repo.create({ name });
    },
    onSuccess: () => { toast.success("Added"); invalidateAllAppData(qc); },
    onError: (e: any) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: async (id: string) => { await exp_cats_repo.remove(id); },
    onSuccess: () => invalidateAllAppData(qc),
  });
  return (
    <div className="space-y-3">
      <Card className="p-4">
        <form onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); const n = String(fd.get("name") ?? "").trim(); if (n) add.mutate(n); (e.currentTarget as HTMLFormElement).reset(); }} className="flex gap-2">
          <Input name="name" placeholder="e.g. Petrol, Electricity, Tea" required />
          <Button type="submit"><Plus className="h-4 w-4" /></Button>
        </form>
      </Card>
      <Card className="divide-y">
        {cats.length === 0 && <div className="p-4 text-sm text-muted-foreground">No categories. Add some above.</div>}
        {cats.map((c) => (
          <div key={c.id} className="p-3 flex items-center justify-between">
            <div className="font-medium">{c.name}</div>
            <Button size="icon" variant="ghost" onClick={() => del.mutate(c.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
          </div>
        ))}
      </Card>
    </div>
  );
}
