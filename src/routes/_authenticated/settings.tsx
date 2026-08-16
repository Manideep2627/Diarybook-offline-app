import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, PageContent } from "@/components/page-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { LogOut, Download, RefreshCw, AlertTriangle } from "lucide-react";
import { invalidateAllAppData } from "@/lib/query-invalidation";
import { useBusinessSettings } from "@/hooks/useBusinessSettings";
import { businessSettingsRepo } from "@/lib/offline/repositories";
import { getDB, clearLocalData } from "@/lib/offline/db";
import { ALL_ENTITIES } from "@/lib/offline/types";
import { failedCount, pendingCount, clearFailed } from "@/lib/offline/sync-queue";
import { triggerSync } from "@/lib/offline/sync-engine";

export const Route = createFileRoute("/_authenticated/settings")({
  component: SettingsPage,
});

function SettingsPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const saved = typeof window !== "undefined" && localStorage.getItem("theme") === "dark";
    setDark(saved);
    document.documentElement.classList.toggle("dark", saved);
  }, []);

  const { data: settings } = useBusinessSettings();

  const [syncCounts, setSyncCounts] = useState({ pending: 0, failed: 0 });
  const [resyncing, setResyncing] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      const [p, f] = await Promise.all([pendingCount(), failedCount()]);
      if (!cancelled) setSyncCounts({ pending: p, failed: f });
    };
    poll();
    const id = setInterval(poll, 3000);
    return () => { cancelled = true; clearInterval(id); };
  }, []);

  async function resyncNow() {
    setResyncing(true);
    try {
      await triggerSync();
      toast.success("Sync attempted");
    } finally {
      setResyncing(false);
    }
  }

  async function clearStuckItems() {
    const n = await clearFailed();
    toast.success(n > 0 ? `Cleared ${n} stuck item${n === 1 ? "" : "s"}` : "Nothing to clear");
    setSyncCounts((s) => ({ ...s, failed: 0 }));
  }

  const save = useMutation({
    mutationFn: async (payload: any) => {
      await businessSettingsRepo.upsert(payload);
    },
    onSuccess: () => { toast.success("Saved"); invalidateAllAppData(qc); },
    onError: (e: any) => toast.error(e.message),
  });

  function toggleDark(v: boolean) {
    setDark(v);
    document.documentElement.classList.toggle("dark", v);
    localStorage.setItem("theme", v ? "dark" : "light");
  }

  async function backup() {
    // Reads from the local IndexedDB store, so a backup works offline too
    // and reflects any changes that haven't finished syncing yet.
    const db = getDB();
    const dump: Record<string, any> = {};
    for (const t of ALL_ENTITIES) {
      dump[t] = (await db.table(t).toArray()).filter((r: any) => r._sync_status !== "deleted");
    }
    const settingsRow = await businessSettingsRepo.get();
    dump.business_settings = settingsRow ? [settingsRow] : [];
    const blob = new Blob([JSON.stringify(dump, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `dairybook-backup-${new Date().toISOString().slice(0,10)}.json`;
    a.click(); URL.revokeObjectURL(url);
    toast.success("Backup downloaded");
  }

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    await clearLocalData();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <>
      <PageHeader title="Settings" description="Business info, preferences and data" />
      <PageContent>
        <Card className="p-4">
          <h3 className="font-semibold mb-3">Business info</h3>
          <form onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            save.mutate({
              business_name: String(fd.get("business_name") ?? ""),
              owner_name: String(fd.get("owner_name") ?? ""),
              address: String(fd.get("address") ?? "") || null,
              phone: String(fd.get("phone") ?? "") || null,
              logo_url: String(fd.get("logo_url") ?? "") || null,
              default_selling_price: Number(fd.get("default_selling_price") || 100),
            });
          }} className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Business name</Label><Input name="business_name" defaultValue={settings?.business_name ?? ""} /></div>
            <div className="space-y-1.5"><Label>Owner name</Label><Input name="owner_name" defaultValue={settings?.owner_name ?? ""} /></div>
            <div className="space-y-1.5"><Label>Phone</Label><Input name="phone" defaultValue={settings?.phone ?? ""} /></div>
            <div className="space-y-1.5"><Label>Logo URL</Label><Input name="logo_url" defaultValue={settings?.logo_url ?? ""} /></div>
            <div className="space-y-1.5"><Label>Default milk selling price (₹ / L)</Label><Input name="default_selling_price" type="number" step="0.01" min="0" defaultValue={(settings as any)?.default_selling_price ?? 100} /></div>
            <div className="md:col-span-2 space-y-1.5"><Label>Address</Label><Textarea name="address" rows={2} defaultValue={settings?.address ?? ""} /></div>
            <div className="md:col-span-2"><Button type="submit" disabled={save.isPending}>Save changes</Button></div>
          </form>
        </Card>

        <Card className="p-4 space-y-2">
          <h3 className="font-semibold">Sync status</h3>
          <p className="text-xs text-muted-foreground">
            {syncCounts.pending} change{syncCounts.pending === 1 ? "" : "s"} waiting to sync to the cloud.
          </p>
          <Button variant="outline" size="sm" onClick={resyncNow} disabled={resyncing}>
            <RefreshCw className={"h-4 w-4 mr-1" + (resyncing ? " animate-spin" : "")} />
            {resyncing ? "Syncing…" : "Sync now"}
          </Button>

          {syncCounts.failed > 0 && (
            <div className="mt-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 space-y-2">
              <div className="flex items-start gap-2 text-sm text-destructive">
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                <span>
                  {syncCounts.failed} change{syncCounts.failed === 1 ? "" : "s"} couldn't be saved to the cloud after
                  several tries — usually a duplicate bill or entry. This won't block anything else from syncing,
                  but it also won't fix itself. If you know which entry it is (e.g. from Billing), delete the
                  duplicate there first. Otherwise, use this to stop retrying it:
                </span>
              </div>
              <Button variant="destructive" size="sm" onClick={clearStuckItems}>
                Clear stuck sync items
              </Button>
            </div>
          )}
        </Card>

        <Card className="p-4 flex items-center justify-between">
          <div><div className="font-semibold">Dark mode</div><div className="text-xs text-muted-foreground">Toggle appearance</div></div>
          <Switch checked={dark} onCheckedChange={toggleDark} />
        </Card>

        <Card className="p-4 space-y-2">
          <h3 className="font-semibold">Data</h3>
          <p className="text-xs text-muted-foreground">Download a full backup of your data as JSON.</p>
          <Button variant="outline" onClick={backup}><Download className="h-4 w-4 mr-1" />Download backup</Button>
        </Card>

        <Card className="p-4 flex items-center justify-between">
          <div><div className="font-semibold">Sign out</div><div className="text-xs text-muted-foreground">End this session</div></div>
          <Button variant="destructive" onClick={signOut}><LogOut className="h-4 w-4 mr-1" />Sign out</Button>
        </Card>
      </PageContent>
    </>
  );
}
