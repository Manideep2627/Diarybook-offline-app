// Generic per-entity repository. The UI always reads/writes through these —
// never through `supabase.from(...)` directly (except auth).
import { getDB } from "./db";
import { enqueue } from "./sync-queue";
import { triggerSync } from "./sync-engine";
import type { BaseRecord, BusinessSettings, EntityName } from "./types";
import { VERSION_FIELD as versionField } from "./types";
import { v4 as uuidv4 } from "uuid";

// monthly_bills has no created_at column (see the matching note in
// sync-engine.ts) - stamping it there anyway made every bill write get
// rejected by Supabase.
const NO_CREATED_AT = new Set<EntityName>(["monthly_bills"]);

async function currentOwnerId(): Promise<string> {
  const meta = await getDB().meta.get("owner_id");
  if (!meta?.value) throw new Error("Not signed in");
  return meta.value as string;
}

export async function setOwnerId(id: string | null): Promise<void> {
  await getDB().meta.put({ key: "owner_id", value: id });
}

export async function getOwnerId(): Promise<string | null> {
  const meta = await getDB().meta.get("owner_id");
  return (meta?.value as string) ?? null;
}

export function repo<T extends BaseRecord>(entity: EntityName) {
  const table = () => getDB().table<T, string>(entity);
  const vField = versionField[entity];

  return {
    async listAll(): Promise<T[]> {
      const ownerId = await currentOwnerId().catch(() => null);
      if (!ownerId) return [];
      return table()
        .where("owner_id")
        .equals(ownerId)
        .toArray()
        .then((rows) => rows.filter((r) => r._sync_status !== "deleted"));
    },
    async get(id: string): Promise<T | undefined> {
      const row = await table().get(id);
      if (!row || row._sync_status === "deleted") return undefined;
      return row;
    },
    async create(partial: Partial<T> & Record<string, unknown>): Promise<T> {
      const ownerId = await currentOwnerId();
      const now = new Date().toISOString();
      const id = (partial.id as string) ?? uuidv4();
      const record = {
        ...partial,
        id,
        owner_id: ownerId,
        ...(NO_CREATED_AT.has(entity) ? {} : { created_at: partial.created_at ?? now }),
        ...(vField === "updated_at" ? { updated_at: now } : {}),
        _sync_status: "dirty",
        _synced_at: null,
      } as unknown as T;
      await table().put(record);
      const { _sync_status, _synced_at, ...payload } = record as Record<string, unknown> & T;
      void _sync_status;
      void _synced_at;
      await enqueue(entity, id, "create", payload);
      // Push immediately if we're online, instead of waiting for the next
      // app start / reconnect event / manual "Sync Now" — this is what
      // makes an online write reach Supabase without any user action.
      void triggerSync();
      return record;
    },
    async update(id: string, changes: Partial<T>): Promise<T | undefined> {
      const existing = await table().get(id);
      if (!existing) return undefined;
      const now = new Date().toISOString();
      const merged = {
        ...existing,
        ...changes,
        ...(vField === "updated_at" ? { updated_at: now } : {}),
        _sync_status: "dirty",
      } as T;
      await table().put(merged);
      const { _sync_status, _synced_at, ...payload } = merged as Record<string, unknown> & T;
      void _sync_status;
      void _synced_at;
      await enqueue(entity, id, "update", payload);
      void triggerSync();
      return merged;
    },
    async remove(id: string): Promise<void> {
      const existing = await table().get(id);
      if (!existing) return;
      // Soft-delete locally so the UI hides it immediately; a hard delete is queued for Supabase.
      await (table() as unknown as { update: (id: string, changes: object) => Promise<number> }).update(
        id,
        { _sync_status: "deleted" },
      );
      await enqueue(entity, id, "delete", { id });
      void triggerSync();
    },
    async upsertFromRemote(record: T): Promise<void> {
      // Called by the initial pull / realtime listener. Never re-enqueues.
      const existing = await table().get(record.id);
      if (existing?._sync_status === "dirty") {
        // A pending local change wins until it syncs; otherwise last-write-wins
        // by whichever timestamp this table actually has.
        const existingV = (existing as unknown as Record<string, string>)[vField] ?? existing.created_at;
        const remoteV = (record as unknown as Record<string, string>)[vField] ?? record.created_at;
        if (new Date(existingV) >= new Date(remoteV)) return;
      }
      await table().put({
        ...record,
        _sync_status: "clean",
        _synced_at: new Date().toISOString(),
      });
    },
    async deleteFromRemote(id: string): Promise<void> {
      await table().delete(id);
    },
    table,
  };
}

// business_settings is a singleton per owner, keyed by owner_id (its real
// Postgres primary key) instead of a generated id — handled separately from
// the generic id-keyed repo above.
export const businessSettingsRepo = {
  async get(): Promise<BusinessSettings | undefined> {
    const ownerId = await currentOwnerId().catch(() => null);
    if (!ownerId) return undefined;
    const row = await getDB().business_settings.get(ownerId);
    if (!row || row._sync_status === "deleted") return undefined;
    return row;
  },
  async upsert(changes: Partial<BusinessSettings>): Promise<BusinessSettings> {
    const ownerId = await currentOwnerId();
    const existing = await getDB().business_settings.get(ownerId);
    const now = new Date().toISOString();
    const merged = {
      business_name: "",
      owner_name: "",
      phone: null,
      address: null,
      logo_url: null,
      default_selling_price: 0,
      ...existing,
      ...changes,
      owner_id: ownerId,
      created_at: existing?.created_at ?? now,
      updated_at: now,
      _sync_status: "dirty",
    } as BusinessSettings;
    await getDB().business_settings.put(merged);
    const { _sync_status, _synced_at, ...payload } = merged as Record<string, unknown> & BusinessSettings;
    void _sync_status;
    void _synced_at;
    await enqueue("business_settings", ownerId, existing ? "update" : "create", payload);
    void triggerSync();
    return merged;
  },
  async upsertFromRemote(record: BusinessSettings): Promise<void> {
    const existing = await getDB().business_settings.get(record.owner_id);
    if (existing?._sync_status === "dirty") {
      if (new Date(existing.updated_at) >= new Date(record.updated_at)) return;
    }
    await getDB().business_settings.put({
      ...record,
      _sync_status: "clean",
      _synced_at: new Date().toISOString(),
    });
  },
};
