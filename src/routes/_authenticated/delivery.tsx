import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PageHeader, PageContent } from "@/components/page-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import { useMemo, useState } from "react";
import { todayISO, formatQty, monthKey, toLocalISO } from "@/lib/format";
import { toast } from "sonner";
import { invalidateAllAppData } from "@/lib/query-invalidation";
import { useOfflineList } from "@/hooks/useOfflineList";
import { repo } from "@/lib/offline/repositories";
import type { Customer, DailyQuantity, CustomerHoliday } from "@/lib/offline/types";

const daily_qty_repo = repo<DailyQuantity>("daily_quantities");
const holidays_repo = repo<CustomerHoliday>("customer_holidays");

export const Route = createFileRoute("/_authenticated/delivery")({
  component: DeliveryPage,
});

function toISO(d: Date) { return toLocalISO(d); }

function DeliveryPage() {
  const qc = useQueryClient();
  const [customerId, setCustomerId] = useState<string>("");
  const [month, setMonth] = useState<Date>(new Date());
  const [selectedDate, setSelectedDate] = useState<string>(todayISO());
  const [qtyInput, setQtyInput] = useState<string>("");

  const { data: customersAll = [] } = useOfflineList<Customer>("customers");
  const customers = useMemo(
    () => customersAll.filter((c) => c.status === "active").sort((a, b) => a.name.localeCompare(b.name)),
    [customersAll],
  );

  const customer = customers.find((c) => c.id === customerId);

  // Load month range
  const monthStart = useMemo(() => new Date(month.getFullYear(), month.getMonth(), 1), [month]);
  const monthEnd = useMemo(() => new Date(month.getFullYear(), month.getMonth() + 1, 0), [month]);

  const { data: quantitiesAll = [] } = useOfflineList<DailyQuantity>("daily_quantities");
  const quantities = useMemo(() => {
    if (!customerId) return [];
    const start = toISO(monthStart);
    const end = toISO(monthEnd);
    return quantitiesAll.filter((r) => r.customer_id === customerId && r.entry_date >= start && r.entry_date <= end);
  }, [quantitiesAll, customerId, monthStart, monthEnd]);
  const qtyMap = useMemo(() => {
    const m: Record<string, { id: string; quantity: number }> = {};
    quantities.forEach((r) => (m[r.entry_date] = { id: r.id, quantity: Number(r.quantity) }));
    return m;
  }, [quantities]);

  const { data: holidaysAll = [] } = useOfflineList<CustomerHoliday>("customer_holidays");
  const holidays = useMemo(() => {
    if (!customerId) return [];
    const start = toISO(monthStart);
    const end = toISO(monthEnd);
    return holidaysAll.filter((h) => h.customer_id === customerId && h.holiday_date >= start && h.holiday_date <= end);
  }, [holidaysAll, customerId, monthStart, monthEnd]);
  const holidaySet = useMemo(() => new Set(holidays.map((h) => h.holiday_date)), [holidays]);

  const upsertQty = useMutation({
    mutationFn: async ({ date, quantity }: { date: string; quantity: number }) => {
      const existing = quantitiesAll.find((r) => r.customer_id === customerId && r.entry_date === date);
      if (existing) await daily_qty_repo.update(existing.id, { quantity });
      else await daily_qty_repo.create({ customer_id: customerId, entry_date: date, quantity });
    },
    onSuccess: () => { toast.success("Saved"); invalidateAllAppData(qc); },
    onError: (e: any) => toast.error(e.message),
  });

  const removeQty = useMutation({
    mutationFn: async (id: string) => {
      await daily_qty_repo.remove(id);
    },
    onSuccess: () => { toast.success("Reset to default"); invalidateAllAppData(qc); },
  });

  const toggleHoliday = useMutation({
    mutationFn: async (date: string) => {
      const existing = holidays.find((h) => h.holiday_date === date);
      if (existing) {
        await holidays_repo.remove(existing.id);
      } else {
        await holidays_repo.create({ customer_id: customerId, holiday_date: date, note: null });
      }
    },
    onSuccess: () => invalidateAllAppData(qc),
    onError: (e: any) => toast.error(e.message),
  });

  const isHoliday = holidaySet.has(selectedDate);
  const entry = qtyMap[selectedDate];
  const effective = isHoliday ? 0 : entry ? entry.quantity : (customer ? Number(customer.default_quantity) : 0);

  const holidayDates = useMemo(() => (holidays as any[]).map((h) => new Date(h.holiday_date + "T00:00:00")), [holidays]);
  const customDates = useMemo(() => Object.keys(qtyMap).filter((d) => !holidaySet.has(d)).map((d) => new Date(d + "T00:00:00")), [qtyMap, holidaySet]);

  function onSelectDate(d?: Date) {
    if (!d) return;
    const iso = toISO(d);
    setSelectedDate(iso);
    const e = qtyMap[iso];
    setQtyInput(e ? String(e.quantity) : "");
  }

  return (
    <>
      <PageHeader title="Daily Quantity" description="Per-customer daily milk delivery" />
      <PageContent>
        <Card className="p-4">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Customer</Label>
              <Select value={customerId} onValueChange={(v) => { setCustomerId(v); setSelectedDate(todayISO()); setQtyInput(""); }}>
                <SelectTrigger><SelectValue placeholder="Select customer" /></SelectTrigger>
                <SelectContent>
                  {(customers as any[]).map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${c.phone}` : ""}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {customer && (
              <div className="text-sm text-muted-foreground self-end">
                Default: <b>{Number(customer.default_quantity)} L</b> · ₹{Number(customer.price_per_liter)}/L
              </div>
            )}
          </div>
        </Card>

        {!customerId && <div className="text-sm text-muted-foreground">Choose a customer to enter daily quantities.</div>}

        {customerId && (
          <div className="grid gap-3 lg:grid-cols-2">
            <Card className="p-3">
              <div className="text-xs text-muted-foreground mb-2">
                <span className="inline-block w-3 h-3 rounded-sm bg-destructive align-middle mr-1" /> Holiday (0 L)
                <span className="inline-block w-3 h-3 rounded-sm bg-primary/60 ml-3 align-middle mr-1" /> Custom quantity
              </div>
              <Calendar
                mode="single"
                month={month}
                onMonthChange={setMonth}
                selected={new Date(selectedDate + "T00:00:00")}
                onSelect={onSelectDate}
                modifiers={{ holiday: holidayDates, custom: customDates }}
                modifiersClassNames={{
                  holiday: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
                  custom: "bg-primary/20 text-foreground font-semibold",
                }}
                className="rounded-md border pointer-events-auto"
              />
            </Card>

            <Card className="p-4 space-y-3">
              <div>
                <div className="text-xs text-muted-foreground">Selected date</div>
                <div className="text-lg font-semibold">{selectedDate}</div>
                <div className="text-sm text-muted-foreground">
                  Current: <b>{formatQty(effective)}</b>{isHoliday ? " (Holiday)" : entry ? " (custom)" : " (default)"}
                </div>
              </div>

              {!isHoliday && (
                <div className="space-y-1.5">
                  <Label>Quantity for this date (L)</Label>
                  <div className="flex gap-2">
                    <Input
                      type="number"
                      step="0.25"
                      min="0"
                      value={qtyInput}
                      placeholder={String(customer?.default_quantity ?? "")}
                      onChange={(e) => setQtyInput(e.target.value)}
                    />
                    <Button
                      onClick={() => {
                        const n = Number(qtyInput);
                        if (!Number.isFinite(n) || n < 0) return toast.error("Enter valid quantity");
                        upsertQty.mutate({ date: selectedDate, quantity: n });
                      }}
                    >Save</Button>
                    {entry && (
                      <Button variant="outline" onClick={() => { removeQty.mutate(entry.id); setQtyInput(""); }}>
                        Use default
                      </Button>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground">Leave blank + save default via "Use default". Empty entries fall back to {Number(customer?.default_quantity)} L.</div>
                </div>
              )}

              <div className="pt-2 border-t">
                <Button
                  variant={isHoliday ? "destructive" : "outline"}
                  onClick={() => toggleHoliday.mutate(selectedDate)}
                  className="w-full"
                >
                  {isHoliday ? "Remove holiday" : "Mark as holiday (0 L)"}
                </Button>
              </div>
            </Card>
          </div>
        )}
      </PageContent>
    </>
  );
}
