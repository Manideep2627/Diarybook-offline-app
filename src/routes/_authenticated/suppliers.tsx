import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PageHeader, PageContent } from "@/components/page-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Search } from "lucide-react";
import { invalidateAllAppData } from "@/lib/query-invalidation";
import { useOfflineList } from "@/hooks/useOfflineList";
import { repo } from "@/lib/offline/repositories";
import type { Supplier } from "@/lib/offline/types";

export const Route = createFileRoute("/_authenticated/suppliers")({
  component: SuppliersPage,
});

const suppliers_repo = repo<Supplier>("suppliers");

function SuppliersPage() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [search, setSearch] = useState("");

  const { data: suppliersRaw = [] } = useOfflineList<Supplier>("suppliers");
  const suppliers = useMemo(
    () => [...suppliersRaw].sort((a, b) => a.name.localeCompare(b.name)),
    [suppliersRaw],
  );

  const filteredSuppliers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return suppliers as any[];
    return (suppliers as any[]).filter((s) => (s.name ?? "").toLowerCase().includes(q));
  }, [suppliers, search]);

  const save = useMutation({
    mutationFn: async (payload: any) => {
      if (editing) await suppliers_repo.update(editing.id, payload);
      else await suppliers_repo.create(payload);
    },
    onSuccess: () => { toast.success("Saved"); setOpen(false); invalidateAllAppData(qc); },
    onError: (e: any) => toast.error(e.message),
  });

  const del = useMutation({
    mutationFn: async (id: string) => { await suppliers_repo.remove(id); },
    onSuccess: () => { toast.success("Deleted"); invalidateAllAppData(qc); },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <>
      <PageHeader
        title="Suppliers"
        action={<Button size="sm" onClick={() => { setEditing(null); setOpen(true); }}><Plus className="h-4 w-4 mr-1" />Add supplier</Button>}
      />
      <PageContent>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search suppliers by name…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredSuppliers.map((s: any) => (
            <Card key={s.id} className="p-4">
              <div className="flex items-start justify-between">
                <div className="min-w-0">
                  <div className="font-semibold truncate">{s.name}</div>
                  <div className="text-xs text-muted-foreground">{s.phone}</div>
                </div>
                <div className="flex items-center gap-1">
                  <Button size="icon" variant="ghost" onClick={() => { setEditing(s); setOpen(true); }}><Pencil className="h-4 w-4" /></Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild><Button size="icon" variant="ghost"><Trash2 className="h-4 w-4 text-destructive" /></Button></AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader><AlertDialogTitle>Delete {s.name}?</AlertDialogTitle></AlertDialogHeader>
                      <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => del.mutate(s.id)}>Delete</AlertDialogAction></AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>
              {s.notes && <div className="text-sm text-muted-foreground mt-2">{s.notes}</div>}
            </Card>
          ))}
          {suppliers.length === 0 && (
            <div className="col-span-full text-muted-foreground">No suppliers yet.</div>
          )}
          {suppliers.length > 0 && filteredSuppliers.length === 0 && (
            <div className="col-span-full text-center text-muted-foreground py-6">No suppliers found.</div>
          )}
        </div>
      </PageContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{editing ? "Edit" : "Add"} supplier</DialogTitle></DialogHeader>
          <form onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            save.mutate({
              name: String(fd.get("name")).trim(),
              phone: String(fd.get("phone") ?? "") || null,
              address: String(fd.get("address") ?? "") || null,
              notes: String(fd.get("notes") ?? "") || null,
            });
          }} className="space-y-3">
            <div className="space-y-1.5"><Label>Name</Label><Input name="name" required defaultValue={editing?.name} /></div>
            <div className="space-y-1.5"><Label>Phone</Label><Input name="phone" defaultValue={editing?.phone ?? ""} /></div>
            <div className="space-y-1.5"><Label>Address</Label><Textarea name="address" rows={2} defaultValue={editing?.address ?? ""} /></div>
            <div className="space-y-1.5"><Label>Notes</Label><Textarea name="notes" rows={2} defaultValue={editing?.notes ?? ""} /></div>
            <DialogFooter><Button type="submit" disabled={save.isPending}>Save</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
