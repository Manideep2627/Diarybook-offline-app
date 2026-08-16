import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PageHeader, PageContent } from "@/components/page-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { useState, useMemo } from "react";
import { toast } from "sonner";
import { formatINR, todayISO, monthKey, toLocalISO } from "@/lib/format";
import { calculateEmployeeSummary, type EmployeeTxn, type EmployeeLeave as EmployeeLeaveCalc } from "@/lib/employee-summary";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { invalidateAllAppData } from "@/lib/query-invalidation";
import { useOfflineList } from "@/hooks/useOfflineList";
import { repo } from "@/lib/offline/repositories";
import type { Employee, EmployeeLeave, EmployeeTransaction } from "@/lib/offline/types";

const employees_repo = repo<Employee>("employees");
const emp_leaves_repo = repo<EmployeeLeave>("employee_leaves");
const emp_txns_repo = repo<EmployeeTransaction>("employee_transactions");

export const Route = createFileRoute("/_authenticated/employees")({
  component: EmployeesPage,
});

function EmployeesPage() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [selected, setSelected] = useState<Employee | null>(null);

  const currentMonth = monthKey(new Date());

  const { data: employeesRaw = [] } = useOfflineList<Employee>("employees");
  const employees = useMemo(() => [...employeesRaw].sort((a, b) => a.name.localeCompare(b.name)), [employeesRaw]);

  // Shared data sources — the Card and the Ledger both derive their numbers
  // from these exact rows via calculateEmployeeSummary().
  const { data: allLeaves = [] } = useOfflineList<EmployeeLeave>("employee_leaves");
  const { data: allTxns = [] } = useOfflineList<EmployeeTransaction>("employee_transactions");

  const invalidateAll = (employeeId?: string) => {
    invalidateAllAppData(qc);
    void employeeId;
  };

  const save = useMutation({
    mutationFn: async (payload: any) => {
      if (editing) await employees_repo.update(editing.id, payload);
      else await employees_repo.create(payload);
    },
    onSuccess: () => {
      toast.success("Saved");
      setOpen(false);
      invalidateAll(editing?.id);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const del = useMutation({
    mutationFn: async (id: string) => { await employees_repo.remove(id); },
    onSuccess: () => { toast.success("Deleted"); invalidateAll(); if (selected) setSelected(null); },
  });

  return (
    <>
      <PageHeader
        title="Employees"
        action={<Button size="sm" onClick={() => { setEditing(null); setOpen(true); }}><Plus className="h-4 w-4 mr-1" />Add</Button>}
      />
      <PageContent>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {employees.map((e) => {
            const s = calculateEmployeeSummary(e.id, currentMonth, e.monthly_salary, allTxns, allLeaves);
            return (
              <Card key={e.id} className="p-4">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="font-semibold">{e.name}</div>
                    <div className="text-xs text-muted-foreground">{e.phone}</div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button size="icon" variant="ghost" onClick={() => { setEditing(e); setOpen(true); }}><Pencil className="h-4 w-4" /></Button>
                    <AlertDialog>
                      <AlertDialogTrigger asChild><Button size="icon" variant="ghost"><Trash2 className="h-4 w-4 text-destructive" /></Button></AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader><AlertDialogTitle>Delete {e.name}?</AlertDialogTitle></AlertDialogHeader>
                        <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => del.mutate(e.id)}>Delete</AlertDialogAction></AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-1 text-xs">
                  <Row2 label="Salary" value={formatINR(e.monthly_salary)} />
                  <Row2 label={`Leaves (${s.leaveCount}d)`} value={"− " + formatINR(s.leaveDeduction)} negative />
                  <Row2 label="Advance" value={"− " + formatINR(s.advances)} negative />
                  <Row2 label="Overtime" value={"+ " + formatINR(s.overtime)} positive />
                  <Row2 label="Expenses & Misc" value={"− " + formatINR(s.expenses + s.miscellaneous)} negative />
                  <Row2 label="Adjust" value={(s.adjustments >= 0 ? "+ " : "− ") + formatINR(Math.abs(s.adjustments))} />
                  <div className="col-span-2 mt-1 pt-1 border-t flex justify-between font-bold text-primary">
                    <span>Net salary</span><span>{formatINR(s.finalNetSalary)}</span>
                  </div>
                </div>
                <Button variant="outline" size="sm" className="w-full mt-3" onClick={() => setSelected(e)}>Manage · Ledger</Button>
              </Card>
            );
          })}
          {employees.length === 0 && <div className="col-span-full text-muted-foreground">No employees yet.</div>}
        </div>
      </PageContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{editing ? "Edit" : "Add"} employee</DialogTitle></DialogHeader>
          <form onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            save.mutate({
              name: String(fd.get("name")).trim(),
              phone: String(fd.get("phone") ?? "") || null,
              address: String(fd.get("address") ?? "") || null,
              joining_date: String(fd.get("joining_date") || todayISO()),
              monthly_salary: Number(fd.get("monthly_salary") ?? 0),
              status: String(fd.get("status") ?? "active"),
            });
          }} className="space-y-3">
            <div className="space-y-1.5"><Label>Name</Label><Input name="name" required defaultValue={editing?.name} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label>Phone</Label><Input name="phone" defaultValue={editing?.phone ?? ""} /></div>
              <div className="space-y-1.5"><Label>Status</Label>
                <Select name="status" defaultValue={editing?.status ?? "active"}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="active">Active</SelectItem><SelectItem value="inactive">Inactive</SelectItem></SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label>Joining date</Label><Input name="joining_date" type="date" defaultValue={editing?.joining_date ?? todayISO()} /></div>
              <div className="space-y-1.5"><Label>Monthly salary</Label><Input name="monthly_salary" type="number" step="0.01" min="0" required defaultValue={editing?.monthly_salary ?? 0} /></div>
            </div>
            <div className="space-y-1.5"><Label>Address</Label><Textarea name="address" rows={2} defaultValue={editing?.address ?? ""} /></div>
            <DialogFooter><Button type="submit" disabled={save.isPending}>Save</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!selected} onOpenChange={(v) => !v && setSelected(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          {selected && <EmployeeLedger emp={selected} allTxns={allTxns} allLeaves={allLeaves} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function EmployeeLedger({ emp, allTxns, allLeaves }: { emp: Employee; allTxns: EmployeeTransaction[]; allLeaves: EmployeeLeave[] }) {
  const qc = useQueryClient();
  const [month, setMonth] = useState(monthKey(new Date()));
  const [txnOpen, setTxnOpen] = useState(false);

  const invalidateAll = () => {
    invalidateAllAppData(qc);
  };

  // Derive everything from the same shared source as the Card.
  const s = useMemo(
    () => calculateEmployeeSummary(emp.id, month, emp.monthly_salary, allTxns as unknown as EmployeeTxn[], allLeaves as unknown as EmployeeLeaveCalc[]),
    [emp.id, emp.monthly_salary, month, allTxns, allLeaves],
  );

  const monthPrefix = month.slice(0, 7);
  const leaveDates = useMemo(
    () => new Set(allLeaves.filter((l) => l.employee_id === emp.id).map((l) => l.leave_date)),
    [allLeaves, emp.id],
  );
  // allTxns already carries full rows (id, remark, etc.) since it comes straight
  // from the local IndexedDB table — no separate "full" fetch needed here.
  const monthTxns = useMemo(
    () =>
      allTxns
        .filter((t) => t.employee_id === emp.id && t.txn_date.startsWith(monthPrefix))
        .sort((a, b) => (a.txn_date < b.txn_date ? 1 : -1)),
    [allTxns, emp.id, monthPrefix],
  );

  const monthDate = new Date(month);

  const toggleLeave = useMutation({
    mutationFn: async (d: Date) => {
      const iso = toLocalISO(d);
      const existing = allLeaves.find((l) => l.employee_id === emp.id && l.leave_date === iso);
      if (existing) {
        await emp_leaves_repo.remove(existing.id);
      } else {
        await emp_leaves_repo.create({ employee_id: emp.id, leave_date: iso, note: null });
      }
    },
    onSuccess: invalidateAll,
    onError: (e: any) => toast.error(e.message),
  });

  const delTxn = useMutation({
    mutationFn: async (id: string) => { await emp_txns_repo.remove(id); },
    onSuccess: invalidateAll,
  });

  return (
    <div className="space-y-4">
      <DialogHeader><DialogTitle>{emp.name} — Ledger</DialogTitle></DialogHeader>

      <div className="flex items-center gap-2">
        <Label>Month</Label>
        <Input type="month" value={month.slice(0, 7)} onChange={(e) => setMonth(e.target.value + "-01")} className="w-auto" />
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-sm">
        <div className="stat-card"><div className="text-muted-foreground text-xs">Base salary</div><div className="font-bold">{formatINR(emp.monthly_salary)}</div></div>
        <div className="stat-card"><div className="text-muted-foreground text-xs">Leaves ({s.leaveCount} d)</div><div className="font-bold text-destructive">− {formatINR(s.leaveDeduction)}</div></div>
        <div className="stat-card"><div className="text-muted-foreground text-xs">Advances</div><div className="font-bold text-destructive">− {formatINR(s.advances)}</div></div>
        <div className="stat-card"><div className="text-muted-foreground text-xs">Expenses</div><div className="font-bold text-destructive">− {formatINR(s.expenses)}</div></div>
        <div className="stat-card"><div className="text-muted-foreground text-xs">Miscellaneous</div><div className="font-bold text-destructive">− {formatINR(s.miscellaneous)}</div></div>
        <div className="stat-card"><div className="text-muted-foreground text-xs">Overtime</div><div className="font-bold text-success">+ {formatINR(s.overtime)}</div></div>
        <div className="stat-card"><div className="text-muted-foreground text-xs">Adjustments</div><div className="font-bold">+ {formatINR(s.adjustments)}</div></div>
        <div className="stat-card bg-primary/5 col-span-2 md:col-span-1"><div className="text-muted-foreground text-xs">Final salary</div><div className="font-bold text-primary">{formatINR(s.finalNetSalary)}</div></div>
      </div>

      <Tabs defaultValue="leaves">
        <TabsList>
          <TabsTrigger value="leaves">Leaves</TabsTrigger>
          <TabsTrigger value="txns">Transactions</TabsTrigger>
        </TabsList>
        <TabsContent value="leaves">
          <div className="text-xs text-muted-foreground mb-2">Click a date to toggle leave</div>
          <Calendar
            mode="single"
            month={monthDate}
            onMonthChange={(d) => setMonth(monthKey(d))}
            modifiers={{ leave: (d) => leaveDates.has(toLocalISO(d)) }}
            modifiersClassNames={{ leave: "bg-destructive text-destructive-foreground" }}
            onSelect={(d) => d && toggleLeave.mutate(d)}
            selected={undefined}
            className="rounded-md border pointer-events-auto"
          />
        </TabsContent>
        <TabsContent value="txns">
          <div className="flex justify-end mb-2"><Button size="sm" onClick={() => setTxnOpen(true)}><Plus className="h-4 w-4 mr-1" />Add transaction</Button></div>
          <Card className="divide-y">
            {monthTxns.length === 0 && <div className="p-3 text-sm text-muted-foreground">No transactions this month.</div>}
            {monthTxns.map((t) => (
              <div key={t.id} className="p-3 flex items-center justify-between gap-2">
                <div>
                  <div className="font-medium capitalize">{t.txn_type} — {formatINR(t.amount)}</div>
                  <div className="text-xs text-muted-foreground">{t.txn_date} · {t.remark}</div>
                </div>
                <Button size="icon" variant="ghost" onClick={() => delTxn.mutate(t.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
              </div>
            ))}
          </Card>
        </TabsContent>
      </Tabs>

      <TransactionDialog open={txnOpen} onOpenChange={setTxnOpen} employeeId={emp.id} onSaved={invalidateAll} />
    </div>
  );
}

function TransactionDialog({ open, onOpenChange, employeeId, onSaved }: any) {
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const remark = String(fd.get("remark") ?? "").trim();
    if (!remark) return toast.error("Remark is required");
    try {
      await emp_txns_repo.create({
        employee_id: employeeId,
        txn_date: String(fd.get("txn_date") || todayISO()),
        txn_type: String(fd.get("txn_type")) as any,
        amount: Number(fd.get("amount") || 0),
        remark,
      });
    } catch (err: any) {
      return toast.error(err.message);
    }
    toast.success("Transaction saved");
    onOpenChange(false);
    onSaved();
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Add transaction</DialogTitle></DialogHeader>
        <form onSubmit={onSubmit} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Date</Label><Input name="txn_date" type="date" defaultValue={todayISO()} /></div>
            <div className="space-y-1.5"><Label>Type</Label>
              <Select name="txn_type" defaultValue="advance">
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="advance">Advance</SelectItem>
                  <SelectItem value="expense">Daily expense</SelectItem>
                  <SelectItem value="overtime">Overtime</SelectItem>
                  <SelectItem value="adjustment">Adjustment</SelectItem>
                  <SelectItem value="miscellaneous">Miscellaneous</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5"><Label>Amount</Label><Input name="amount" type="number" step="0.01" min="0" required /></div>
          <div className="space-y-1.5"><Label>Remark (required)</Label><Textarea name="remark" required rows={2} /></div>
          <DialogFooter><Button type="submit">Save</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Row2({ label, value, negative, positive }: { label: string; value: string; negative?: boolean; positive?: boolean }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className={negative ? "text-destructive" : positive ? "text-success" : ""}>{value}</span>
    </div>
  );
}
