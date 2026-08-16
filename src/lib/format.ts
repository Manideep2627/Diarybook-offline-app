// Format helpers for INR currency, dates, and month labels.
export const formatINR = (n: number | null | undefined) => {
  const v = Number(n ?? 0);
  return "₹" + v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

export const formatQty = (n: number | null | undefined) => {
  const v = Number(n ?? 0);
  return v.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " L";
};

// Format a Date as local YYYY-MM-DD (avoids UTC shift that made "26" become "25" in IST).
export const toLocalISO = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

export const toDateInput = (d: Date | string) => {
  const date = typeof d === "string" ? new Date(d) : d;
  return toLocalISO(date);
};

export const todayISO = () => toLocalISO(new Date());

export const monthKey = (d: Date | string) => {
  const date = typeof d === "string" ? new Date(d) : d;
  return toLocalISO(new Date(date.getFullYear(), date.getMonth(), 1));
};

export const monthLabel = (iso: string) => {
  // Parse YYYY-MM-DD as local to avoid UTC shift.
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  return date.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
};

export const daysInMonth = (iso: string) => {
  const [y, m] = iso.split("-").map(Number);
  return new Date(y, m, 0).getDate();
};

export const iterateMonthDates = (iso: string): string[] => {
  const [y, m] = iso.split("-").map(Number);
  const total = new Date(y, m, 0).getDate();
  const arr: string[] = [];
  for (let i = 1; i <= total; i++) {
    arr.push(toLocalISO(new Date(y, m - 1, i)));
  }
  return arr;
};
