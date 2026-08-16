// Drains the local sync queue against Supabase when online, and pulls remote
// data down into IndexedDB. Idempotent: creates use client-generated UUIDs
// (or owner_id for the business_settings singleton) so replay never duplicates.
import { supabase } from "@/integrations/supabase/client";
import { getDB } from "./db";
import { markDone, markFailed, markProcessing, nextPending, pendingCount } from "./sync-queue";
import { ALL_ENTITIES, type EntityName } from "./types";

type SyncState = "idle" | "syncing" | "error";
type Listener = (state: SyncState, pending: number) => void;
const listeners = new Set<Listener>();
let state: SyncState = "idle";

export function onSyncState(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

async function emit() {
  const pending = await pendingCount().catch(() => 0);
  listeners.forEach((l) => l(state, pending));
}

const PAGE_SIZE = 1000;

// Supabase caps a single select at 1000 rows by default. Without paging
// through the full result, any table that grows past 1000 rows would
// silently truncate here — and combined with the deletion-reconciliation
// below, a truncated fetch would wrongly look like "everything past row
// 1000 was deleted" and erase real local data. Always fetch every page.
async function fetchAllRows(entity: EntityName, ownerId: string): Promise<Array<Record<string, unknown>>> {
  const rows: Array<Record<string, unknown>> = [];
  let from = 0;
  for (;;) {
    const { data, error } = await supabase
      .from(entity)
      .select("*")
      .eq("owner_id", ownerId)
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    rows.push(...(data as Array<Record<string, unknown>>));
    if (data.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return rows;
}

export async function pullAll(ownerId: string): Promise<void> {
  const db = getDB();

  // Fire all 16 table pulls + business_settings at once instead of waiting
  // for each one to finish before starting the next — this is what made
  // reconnecting feel slow (16 sequential round trips vs. 17 parallel ones).
  const tablePulls = ALL_ENTITIES.map(async (entity) => {
    const data = await fetchAllRows(entity, ownerId);
    const table = db.table(entity);
    const remoteIds = new Set(data.map((row) => row.id as string));
    await db.transaction("rw", table, async () => {
      for (const row of data) {
        const existing = await table.get(row.id as string);
        if (existing && (existing as { _sync_status?: string })._sync_status === "dirty") continue;
        await table.put({ ...row, _sync_status: "clean", _synced_at: new Date().toISOString() });
      }
      // Reconcile deletions made on another device: a local row that's
      // already synced ("clean") but no longer present on Supabase was
      // deleted elsewhere. Without this check, a device that was offline
      // when another device deleted something would never learn about it —
      // the old pullAll only ever added/updated rows, never removed any.
      // A "dirty" row (not yet pushed) is protected — it just hasn't synced
      // yet, it wasn't deleted.
      const localRows = (await table.where("owner_id").equals(ownerId).toArray()) as Array<
        Record<string, unknown> & { id: string; _sync_status?: string }
      >;
      for (const local of localRows) {
        if (local._sync_status === "dirty") continue;
        if (!remoteIds.has(local.id)) await table.delete(local.id);
      }
    });
  });

  const settingsPull = (async () => {
    // business_settings is a singleton keyed by owner_id, not id.
    const { data: settingsRow, error: settingsErr } = await supabase
      .from("business_settings")
      .select("*")
      .eq("owner_id", ownerId)
      .maybeSingle();
    if (settingsErr) throw settingsErr;
    if (settingsRow) {
      const existing = await db.business_settings.get(ownerId);
      if (!existing || (existing as { _sync_status?: string })._sync_status !== "dirty") {
        await db.business_settings.put({
          ...(settingsRow as Record<string, unknown> & { owner_id: string }),
          _sync_status: "clean",
          _synced_at: new Date().toISOString(),
        } as never);
      }
    }
  })();

  await Promise.all([...tablePulls, settingsPull]);
}

// monthly_bills is the one table with no created_at column (it uses
// generated_at instead) - every other table has one. A record that ever
// picked up a created_at field locally (from before this fix, or from a
// stale cached copy) would otherwise keep getting rejected by Supabase
// forever with "Could not find the 'created_at' column of 'monthly_bills'"
// - which is why EVERY bill create/update, including every payment
// recorded against a bill, has never actually reached Supabase.
const TABLES_WITHOUT_CREATED_AT = new Set<EntityName | "business_settings">(["monthly_bills"]);

function stripBookkeeping(payload: Record<string, unknown>, table: EntityName | "business_settings") {
  const { _sync_status, _synced_at, ...clean } = payload;
  void _sync_status;
  void _synced_at;
  if (TABLES_WITHOUT_CREATED_AT.has(table)) {
    const { created_at, ...withoutCreatedAt } = clean;
    void created_at;
    return withoutCreatedAt;
  }
  return clean;
}

export async function drainOnce(): Promise<{ processed: number; remaining: number }> {
  state = "syncing";
  void emit();
  let processed = 0;
  try {
    // Before the MAX_RETRIES cap, a single permanently-failing item (e.g. a
    // duplicate bill rejected by Supabase's unique constraint) would stay
    // "pending" forever and get re-picked-up by nextPending() on every pass
    // of this loop — spinning indefinitely on that one item and never
    // finishing the drain. Now markFailed() moves it to a terminal "failed"
    // status after MAX_RETRIES, so nextPending() stops returning it and the
    // loop can actually finish.
    while (true) {
      const batch = await nextPending(10);
      if (batch.length === 0) break;
      // Each item in a batch is always a different record — enqueue()
      // already replaces any existing pending write for the same record
      // before adding a new one, so two items here can never target the
      // same row. That makes it safe to push all 10 at once instead of
      // one network round-trip at a time. This is the concrete reason
      // bulk actions (e.g. "Generate bills" for 30 customers) felt much
      // slower than a single Products write: 30 sequential requests vs.
      // one. Same architecture, same repository, same sync path as
      // Products the whole time — just doing far more network round
      // trips per click, one at a time.
      const results = await Promise.all(
        batch.map(async (item) => {
          try {
            await markProcessing(item.id);
            const table = item.entity as EntityName | "business_settings";
            if (item.op === "delete") {
              const idColumn = table === "business_settings" ? "owner_id" : "id";
              const { error } = await supabase.from(table).delete().eq(
                idColumn as never,
                item.record_id,
              );
              if (error) throw error;
              if (table === "business_settings") {
                await getDB().business_settings.delete(item.record_id);
              } else {
                await getDB().table(table).delete(item.record_id);
              }
            } else {
              const payload = stripBookkeeping(item.payload, table);
              const { data, error } = await supabase
                .from(table)
                .upsert(payload as never, table === "business_settings" ? { onConflict: "owner_id" } : undefined)
                .select()
                .maybeSingle();
              if (error) throw error;
              const targetTable = table === "business_settings" ? getDB().business_settings : getDB().table(table);
              if (data) {
                await (targetTable as unknown as { put: (r: unknown) => Promise<unknown> }).put({
                  ...(data as Record<string, unknown>),
                  _sync_status: "clean",
                  _synced_at: new Date().toISOString(),
                });
              } else {
                await (targetTable as unknown as { update: (id: string, c: object) => Promise<unknown> }).update(
                  item.record_id,
                  { _sync_status: "clean", _synced_at: new Date().toISOString() },
                );
              }
            }
            await markDone(item.id);
            return { ok: true as const };
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            const gaveUp = await markFailed(item.id, msg);
            return { ok: false as const, gaveUp };
          }
        }),
      );
      processed += results.filter((r) => r.ok).length;
      const anyStuckFailure = results.some((r) => !r.ok && !r.gaveUp);
      if (anyStuckFailure) {
        state = "error";
        // Small backoff before the next batch, same as before - just
        // applied once per batch instead of once per item now.
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    if (state !== "error") state = "idle";
  } finally {
    void emit();
  }
  const remaining = await pendingCount();
  return { processed, remaining };
}

let running = false;
// If a write enqueues a new item while a drain is already in flight, the
// in-flight drainOnce() may have already finished its last nextPending()
// check and be past the point of picking it up. rerunRequested makes sure
// that new item gets pushed right after the current pass finishes, instead
// of sitting queued until the next explicit trigger (next write, reconnect,
// or manual Sync Now).
let rerunRequested = false;
export async function triggerSync(): Promise<void> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  if (running) {
    rerunRequested = true;
    return;
  }
  running = true;
  try {
    do {
      rerunRequested = false;
      await drainOnce();
    } while (rerunRequested);
  } finally {
    running = false;
  }
}
