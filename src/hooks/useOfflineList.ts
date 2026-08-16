// Reads a table from IndexedDB via TanStack Query. UI always reads locally —
// the sync engine + realtime listener keep the local store fresh in the background.
import { useQuery } from "@tanstack/react-query";
import { repo } from "@/lib/offline/repositories";
import type { BaseRecord, EntityName } from "@/lib/offline/types";

export function useOfflineList<T extends BaseRecord>(entity: EntityName) {
  return useQuery({
    queryKey: [entity],
    queryFn: () => repo<T>(entity).listAll(),
    staleTime: 30_000,
  });
}
