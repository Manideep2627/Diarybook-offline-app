// Centralized Supabase Realtime manager. Writes changes into IndexedDB, then
// invalidates the matching TanStack Query keys so open screens refresh.
import type { QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getDB } from "./db";
import { repo, businessSettingsRepo } from "./repositories";
import { ALL_ENTITIES, type EntityName, type BaseRecord, type BusinessSettings } from "./types";

let started = false;
let channel: ReturnType<typeof supabase.channel> | null = null;

export function startRealtime(queryClient: QueryClient, ownerId: string): () => void {
  if (started) return () => {};
  started = true;
  channel = supabase.channel(`dairybook:${ownerId}`);

  for (const entity of ALL_ENTITIES) {
    channel.on(
      "postgres_changes",
      { event: "*", schema: "public", table: entity, filter: `owner_id=eq.${ownerId}` },
      async (payload) => {
        if (payload.eventType === "DELETE") {
          await repo<BaseRecord>(entity).deleteFromRemote(payload.old.id as string);
        } else if (payload.new) {
          // upsertFromRemote is the SAME timestamp-aware conflict check
          // pullAll already uses — it only keeps the local "dirty" (not yet
          // pushed) copy if it's genuinely newer than what just arrived,
          // instead of blindly dropping every incoming update whenever the
          // local row happens to be dirty for any reason. That blind-skip
          // was the actual bug: an edit on one device could sit ignored on
          // another, or worse, get silently overwritten by that other
          // device's own stale pending write.
          await repo<BaseRecord>(entity).upsertFromRemote(payload.new as BaseRecord);
        }
        queryClient.invalidateQueries({ queryKey: [entity as EntityName] });
      },
    );
  }

  // business_settings is a singleton keyed by owner_id, handled separately.
  channel.on(
    "postgres_changes",
    { event: "*", schema: "public", table: "business_settings", filter: `owner_id=eq.${ownerId}` },
    async (payload) => {
      if (payload.eventType === "DELETE") {
        await getDB().business_settings.delete(ownerId);
      } else if (payload.new) {
        await businessSettingsRepo.upsertFromRemote(payload.new as BusinessSettings);
      }
      queryClient.invalidateQueries({ queryKey: ["business_settings"] });
    },
  );

  channel.subscribe();
  return () => {
    if (channel) supabase.removeChannel(channel);
    channel = null;
    started = false;
  };
}
