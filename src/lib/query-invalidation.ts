import type { QueryClient } from "@tanstack/react-query";

/**
 * Call this in the onSuccess of ANY create/update/delete mutation anywhere
 * in the app. It invalidates every screen's data — Dashboard stats, summary
 * cards, Reports, and every list — so changes show up immediately without
 * needing to navigate away, refresh, or restart the app.
 *
 * This used to invalidate a hand-maintained list of query key prefixes, but
 * those prefixes were written for the old direct-Supabase query keys
 * ("bills", "daily-qty", "business", ...) and didn't match the offline
 * layer's keys (which are just the table name — "monthly_bills",
 * "daily_quantities", "business_settings", ...). Most screens silently
 * never refreshed after a save because of that mismatch. Every query here
 * reads from local IndexedDB, not the network, so a blanket invalidation
 * is cheap — just invalidate everything and let each mounted screen
 * re-read its own local data.
 */
export function invalidateAllAppData(queryClient: QueryClient) {
  queryClient.invalidateQueries();
}
