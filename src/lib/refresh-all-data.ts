import type { QueryClient } from "@tanstack/react-query";

/**
 * Call this after every successful create/update/delete mutation anywhere
 * in the app. Dashboard, Reports, and Billing all read data that's derived
 * from multiple tables (customers, purchases, sales, delivery, expenses,
 * employees, bills), so a change on any one screen can affect what those
 * pages should show. Rather than hand-maintain a fragile map of "which
 * screens depend on which table," this simply refreshes every cached query
 * so nothing is ever left stale. For an app this size the extra refetches
 * are cheap and invisible to the user.
 */
export function refreshAllData(qc: QueryClient) {
  qc.invalidateQueries();
}
