import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PageHeader, PageContent } from "@/components/page-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Calendar } from "@/components/ui/calendar";
import { Search, X, Check } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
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

  // Customer search (local filtering only, no extra Supabase queries)
  const [search, setSearch] = useState<string>("");
  const [listOpen, setListOpen] = useState<boolean>(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    const qDigits = q.replace(/\D/g, "");
    return customers.filter((c) => {
      const nameMatch = (c.name ?? "").toLowerCase().includes(q);
      const phoneDigits = String(c.phone ?? "").replace(/\D/g, "");
      const phoneMatch = qDigits.length > 0 && phoneDigits.includes(qDigits);
      return nameMatch || phoneMatch;
    });
  }, [customers, search]);

  useEffect(() => {
    if (!listOpen) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) setListOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setListOpen(false); };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("touchstart", onOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("touchstart", onOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [listOpen]);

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

  // Load the selected customer's saved quantity for the selected date whenever
  // the customer or date changes (prevents the previous customer's value lingering).
  useEffect(() => {
    const e = qtyMap[selectedDate];
    setQtyInput(e ? String(e.quantity) : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId, selectedDate]);

  function selectCustomer(id: string) {
    setCustomerId(id);
    setQtyInput("");
    setSearch("");
    setListOpen(false);
  }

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
        <Card className="p-4 relative z-20 overflow-visible">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Customer</Label>
              <div className="relative" ref={searchBoxRef}>
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                <Input
                  type="text"
                  inputMode="search"
                  autoComplete="off"
                  className="h-11 pl-9 pr-11 text-base"
                  placeholder="Search customer by name or mobile number..."
                  value={search}
                  onFocus={() => setListOpen(true)}
                  onChange={(e) => { setSearch(e.target.value); setListOpen(true); }}
                />
                {search && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    className="absolute right-1 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
                    onClick={() => { setSearch(""); setListOpen(true); }}
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
                {listOpen && (
                  <div className="absolute left-0 right-0 top-full mt-1 z-50 max-h-64 overflow-y-auto rounded-md border bg-popover text-popover-foreground shadow-lg">
                    {filteredCustomers.length === 0 ? (
                      <div className="px-3 py-3 text-sm text-muted-foreground">No customers found</div>
                    ) : (
                      filteredCustomers.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          className={`w-full min-h-12 px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-muted active:bg-muted ${c.id === customerId ? "bg-muted" : ""}`}
                          onClick={() => selectCustomer(c.id)}
                        >
                          <span className="min-w-0">
                            <span className="block font-medium truncate">{c.name}</span>
                            <span className="block text-xs text-muted-foreground">{c.phone ? c.phone : "No mobile number"}</span>
                          </span>
                          {c.id === customerId && <Check className="h-4 w-4 shrink-0" />}
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
              {customer && (
                <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2 min-h-11">
                  <div className="min-w-0 text-sm">
                    <span className="font-semibold">{customer.name}</span>
                    <span className="text-muted-foreground">{customer.phone ? ` · ${customer.phone}` : ""}</span>
                  </div>
                  <Button type="button" variant="outline" size="sm" className="h-9" onClick={() => setListOpen(true)}>
                    Change
                  </Button>
                </div>
              )}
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
