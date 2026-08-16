import { useQuery } from "@tanstack/react-query";
import { businessSettingsRepo } from "@/lib/offline/repositories";

export function useBusinessSettings() {
  return useQuery({
    queryKey: ["business_settings"],
    queryFn: () => businessSettingsRepo.get(),
    staleTime: 30_000,
  });
}
