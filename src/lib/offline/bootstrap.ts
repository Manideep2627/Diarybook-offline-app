// One-shot bootstrap wired from the React root. Persists the auth session's
// user id into IndexedDB, then triggers a pull + queue-drain + realtime
// subscription whenever we're online (on load, on sign-in, and on reconnect).
//
// IMPORTANT: uses supabase.auth.getSession(), never getUser(). getSession()
// reads the persisted session from localStorage with no network call, so the
// app still knows who's signed in with no connection. getUser() re-validates
// the token against Supabase's servers and will hang/fail offline.
import type { QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { setOwnerId, getOwnerId } from "./repositories";
import { pullAll, triggerSync } from "./sync-engine";
import { startRealtime } from "./realtime-sync";

let stopRealtime: (() => void) | null = null;
// Single lock shared by EVERY sync trigger — startup, sign-in, reconnect,
// visibility change, and the periodic fallback. Previously applySession()
// (startup/auth-change) ran its own separate pull+push with no lock at all,
// so it could overlap with a concurrent resync() from an "online" event or
// the periodic timer — two full pullAll() calls running at once. Routing
// everything through one function with one `syncing` flag makes that
// impossible: whichever trigger arrives first runs to completion before
// any other trigger's sync can start.
let syncing = false;

export async function bootOffline(queryClient: QueryClient): Promise<void> {
  if (typeof window === "undefined") return;

  async function fullSync(reason: string, ownerId: string) {
    if (syncing) return;
    syncing = true;
    try {
      await pullAll(ownerId).catch((e) => console.warn(`[dairybook] sync(${reason}) pull failed`, e));
      await triggerSync();
      if (!stopRealtime) stopRealtime = startRealtime(queryClient, ownerId);
      queryClient.invalidateQueries();
    } finally {
      syncing = false;
    }
  }

  const applySession = async (userId: string | null) => {
    await setOwnerId(userId);
    if (stopRealtime) {
      stopRealtime();
      stopRealtime = null;
    }
    if (!userId) return;
    if (navigator.onLine) {
      await fullSync("session", userId);
    }
    queryClient.invalidateQueries();
  };

  const { data } = await supabase.auth.getSession();
  await applySession(data.session?.user.id ?? null);

  supabase.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") {
      void applySession(session?.user.id ?? null);
    }
  });

  async function resync(reason: string) {
    if (!navigator.onLine) return;
    const ownerId = await getOwnerId();
    if (!ownerId) return;
    await fullSync(reason, ownerId);
  }

  window.addEventListener("online", () => void resync("online-event"));
  // Fallback: the browser's "online" event doesn't fire reliably on every
  // network/webview. Re-check whenever the app regains focus too.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void resync("visibility");
  });
  // On the actual Android/iOS app, "visibilitychange" is known to be
  // unreliable inside a Capacitor WebView — the OS can resume the app
  // without the page ever reporting itself hidden/visible. @capacitor/app's
  // native resume event is the reliable signal for "the person just opened
  // the app after it was in the background," so a change made on another
  // device while this phone was asleep in someone's pocket gets pulled the
  // instant they open it — not up to 5 minutes later. This no-ops safely
  // when running as a plain website (no native shell to report resume).
  import("@capacitor/app")
    .then(({ App }) => {
      App.addListener("appStateChange", ({ isActive }) => {
        if (isActive) void resync("app-resume");
      });
    })
    .catch(() => {
      // Not running inside the native Capacitor shell (e.g. plain browser
      // preview) — visibility/online listeners above already cover this.
    });
  // Second fallback: some WebViews (notably older Android Capacitor builds)
  // never fire "online" at all, and a device can also sit in the foreground
  // without a visibility change for a long time. A quiet periodic check
  // catches both cases. 5 minutes, not seconds — pullAll fetches every row
  // from every table, so running it too often is exactly the "downloads
  // the whole database constantly" slowness this app was built to avoid.
  // Reconnect and visibility-change above already handle the common cases
  // immediately; this is only a backstop for the rare case both are missed.
  // bootOffline() runs exactly once for the app's lifetime (called from
  // __root.tsx's mount effect), so this is the only interval ever created.
  setInterval(() => void resync("periodic"), 5 * 60_000);
}
