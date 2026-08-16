// Persistent queue of local mutations to replay against Supabase once online.
import { getDB } from "./db";
import type { EntityName, SyncQueueItem } from "./types";
import { v4 as uuidv4 } from "uuid";

const MAX_RETRIES = 5;

export async function enqueue(
  entity: EntityName | "business_settings",
  record_id: string,
  op: SyncQueueItem["op"],
  payload: Record<string, unknown>,
): Promise<void> {
  const db = getDB();
  await db.transaction("rw", db.sync_queue, async () => {
    // Every create/update payload here is always the full current row, not
    // a partial diff, so if this record already has other not-yet-sent
    // queue items, they're now redundant — replace them with this one
    // instead of sending several separate pushes for the same row.
    // A "delete" always wins outright: nothing else pending for a row
    // that's about to be deleted is worth keeping.
    const stale = await db.sync_queue
      .where("[entity+record_id]")
      .equals([entity, record_id])
      .and((item) => item.status === "pending" || (op === "delete" && item.status === "failed"))
      .toArray();
    if (stale.length) {
      await db.sync_queue.bulkDelete(stale.map((s) => s.id));
    }
    await db.sync_queue.put({
      id: uuidv4(),
      entity,
      record_id,
      op,
      payload,
      created_at: new Date().toISOString(),
      retry_count: 0,
      status: "pending",
      last_error: null,
    });
  });
}

// Drops any not-yet-sent queue items for a record without replacing them —
// used when a record is deleted so a stuck/failing create-or-update for it
// doesn't keep retrying forever in the background.
export async function clearPendingFor(entity: EntityName | "business_settings", record_id: string): Promise<void> {
  const db = getDB();
  const stale = await db.sync_queue
    .where("[entity+record_id]")
    .equals([entity, record_id])
    .toArray();
  if (stale.length) await db.sync_queue.bulkDelete(stale.map((s) => s.id));
}

export async function nextPending(limit = 25): Promise<SyncQueueItem[]> {
  return getDB().sync_queue.where("status").equals("pending").limit(limit).toArray();
}

export async function markProcessing(id: string): Promise<void> {
  await getDB().sync_queue.update(id, { status: "processing" });
}

export async function markDone(id: string): Promise<void> {
  await getDB().sync_queue.delete(id);
}

// Returns true if the item was permanently given up on (hit MAX_RETRIES),
// false if it's back in the pending queue for another attempt.
export async function markFailed(id: string, error: string): Promise<boolean> {
  const q = getDB().sync_queue;
  const item = await q.get(id);
  if (!item) return false;
  const retry_count = item.retry_count + 1;
  const gaveUp = retry_count >= MAX_RETRIES;
  await q.update(id, {
    status: gaveUp ? "failed" : "pending",
    retry_count,
    last_error: error,
  });
  return gaveUp;
}

export async function pendingCount(): Promise<number> {
  return getDB().sync_queue.where("status").equals("pending").count();
}

export async function failedCount(): Promise<number> {
  return getDB().sync_queue.where("status").equals("failed").count();
}

export async function listFailed(): Promise<SyncQueueItem[]> {
  return getDB().sync_queue.where("status").equals("failed").toArray();
}

// For manual cleanup from Settings when a sync item is permanently stuck
// (e.g. a duplicate that violates a Supabase constraint). This only removes
// the queue entry — it does NOT touch the local record, which stays exactly
// as it is; it just stops trying to push this specific change to Supabase.
export async function clearFailed(): Promise<number> {
  const db = getDB();
  const stuck = await db.sync_queue.where("status").equals("failed").toArray();
  if (stuck.length) await db.sync_queue.bulkDelete(stuck.map((s) => s.id));
  return stuck.length;
}
