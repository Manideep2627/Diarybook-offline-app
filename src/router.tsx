import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        gcTime: 10 * 60_000,
        refetchOnWindowFocus: false,
        refetchOnMount: true,
        retry: 1,
        // Every query in this app reads from local IndexedDB, not the
        // network — the sync engine handles Supabase separately. React
        // Query's default networkMode ("online") pauses ALL queries
        // whenever navigator.onLine is false, even ones that never touch
        // the network, so a screen opened for the first time while offline
        // would just hang until a refresh. "always" makes queries run
        // immediately regardless of connectivity.
        networkMode: "always",
      },
      mutations: {
        // Same reasoning: repo.create/update/remove write to IndexedDB
        // and queue a sync job — they should never be blocked by the
        // browser's online/offline flag.
        networkMode: "always",
      },
    },
  });


  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
  });

  return router;
};
