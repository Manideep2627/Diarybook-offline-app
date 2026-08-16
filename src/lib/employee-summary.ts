// Single source of truth for employee salary math.
// Both the Employee Card and Employee Ledger MUST use this function so
// their displayed values can never diverge.
//
// Inputs are the raw rows from the DB tables. Never read cached/summary
// columns from `employees` (net_salary, advance_amount, leave_count, etc.).

export type EmployeeTxn = {
  employee_id: string;
  txn_type: "advance" | "expense" | "overtime" | "adjustment" | "miscellaneous" | string;
  amount: number | string;
  txn_date: string; // YYYY-MM-DD
};

export type EmployeeLeave = {
  employee_id: string;
  leave_date: string; // YYYY-MM-DD
};

export type EmployeeSummary = {
  leaveCount: number;
  perDay: number;
  leaveDeduction: number;
  advances: number;
  expenses: number;
  miscellaneous: number;
  overtime: number;
  adjustments: number;
  finalNetSalary: number;
  daysInMonth: number;
};

/**
 * Calculate an employee's monthly summary from raw rows only.
 * @param employeeId  employees.id
 * @param currentMonth any YYYY-MM-DD string within the target month (day is ignored)
 * @param monthlySalary employees.monthly_salary
 * @param allTxns all employee_transactions rows (any employee, any month) — will be filtered
 * @param allLeaves all employee_leaves rows (any employee, any month) — will be filtered
 */
export function calculateEmployeeSummary(
  employeeId: string,
  currentMonth: string,
  monthlySalary: number | string,
  allTxns: EmployeeTxn[],
  allLeaves: EmployeeLeave[],
): EmployeeSummary {
  const salary = Number(monthlySalary) || 0;
  const monthPrefix = currentMonth.slice(0, 7); // YYYY-MM
  const [y, m] = monthPrefix.split("-").map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const perDay = daysInMonth > 0 ? salary / daysInMonth : 0;

  const leaves = allLeaves.filter(
    (l) => l.employee_id === employeeId && l.leave_date.startsWith(monthPrefix),
  );
  const leaveCount = leaves.length;
  const leaveDeduction = perDay * leaveCount;

  const txns = allTxns.filter(
    (t) => t.employee_id === employeeId && t.txn_date.startsWith(monthPrefix),
  );
  const sumOf = (type: string) =>
    txns.filter((t) => t.txn_type === type).reduce((s, t) => s + Number(t.amount || 0), 0);

  const advances = sumOf("advance");
  const expenses = sumOf("expense");
  const miscellaneous = sumOf("miscellaneous");
  const overtime = sumOf("overtime");
  const adjustments = sumOf("adjustment");

  const finalNetSalary =
    salary - leaveDeduction - advances - expenses - miscellaneous + overtime + adjustments;

  return {
    leaveCount,
    perDay,
    leaveDeduction,
    advances,
    expenses,
    miscellaneous,
    overtime,
    adjustments,
    finalNetSalary,
    daysInMonth,
  };
}
