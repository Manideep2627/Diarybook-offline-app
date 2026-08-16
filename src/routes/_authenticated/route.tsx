import { createFileRoute, Outlet, Link, useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { DesktopSidebar, MobileBottomNav, navItems } from "@/components/app-nav";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Menu, LogOut, WifiOff, RefreshCw } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { RequireAuth } from "@/components/RequireAuth";
import { useNetworkStatus } from "@/lib/offline/network-status";
import { onSyncState } from "@/lib/offline/sync-engine";
import { useEffect, useState } from "react";

// NOTE: this route used to gate access with a beforeLoad that called
// supabase.auth.getUser() — that makes a network round trip to verify the
// token, so it fails (and bounces the user to /auth) with no connection even
// though they have a valid local session. RequireAuth below checks the
// session client-side instead, via getSession(), which never touches the network.
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  component: () => (
    <RequireAuth>
      <AuthedLayout />
    </RequireAuth>
  ),
});

function OfflineBanner() {
  const { online } = useNetworkStatus();
  const [pending, setPending] = useState(0);

  useEffect(() => onSyncState((_state, p) => setPending(p)), []);

  if (online && pending === 0) return null;

  return (
    <div className="flex items-center justify-center gap-2 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
      {!online ? (
        <>
          <WifiOff className="h-3.5 w-3.5" /> You're offline — changes are saved on this device
          {pending > 0 ? ` (${pending} pending sync)` : ""}
        </>
      ) : (
        <>
          <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Syncing {pending} change{pending === 1 ? "" : "s"}…
        </>
      )}
    </div>
  );
}

function AuthedLayout() {
  const navigate = useNavigate();
  const qc = useQueryClient();

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <div className="min-h-screen flex bg-background">
      <DesktopSidebar />
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar */}
        <header className="app-header flex min-h-14 items-center gap-2 border-b bg-card/90 backdrop-blur px-3 md:px-6">
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="md:hidden"><Menu className="h-5 w-5" /></Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-64 p-0">
              <div className="p-4 font-bold text-lg">DairyBook</div>
              <nav className="p-2 space-y-1">
                {navItems.map((it) => {
                  const Icon = it.icon;
                  return (
                    <Link key={it.to} to={it.to} className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-accent">
                      <Icon className="h-4 w-4" />{it.label}
                    </Link>
                  );
                })}
              </nav>
            </SheetContent>
          </Sheet>
          <div className="font-semibold md:hidden">DairyBook</div>
          <div className="flex-1" />
          <Button variant="ghost" size="sm" onClick={signOut}>
            <LogOut className="h-4 w-4 mr-1" /> <span className="hidden sm:inline">Sign out</span>
          </Button>
        </header>
        {/* Spacer only visible in standalone mode, keeps content clear of the fixed header */}
        <div className="standalone-spacer" />
        <OfflineBanner />
        <main className="flex-1 min-w-0 pb-20 md:pb-6">
          <Outlet />
        </main>
      </div>
      <MobileBottomNav />
    </div>
  );
}
