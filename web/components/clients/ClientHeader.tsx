"use client";
import { useState } from "react";
import { MoreHorizontal, Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PayerChip } from "@/components/clients/PayerChip";
import { canSaveEdit, type Detail } from "@/components/clients/client-detail-state";

/** The same look as `Input`, for the note's few lines (the ui kit has no textarea). */
const TEXTAREA = "w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 md:text-sm dark:bg-input/30";

export interface ClientEditFormProps {
  client: Detail; name: string; note: string; error: string | null; busy: boolean;
  onName: (v: string) => void; onNote: (v: string) => void; onSubmit: () => void; onCancel: () => void;
}

/** The edit dialog's body: what was typed stays, and so does the error, until the save succeeds or the dialog is closed. */
export function ClientEditForm(p: ClientEditFormProps) {
  const t = useTranslations("clients");
  const ta = useTranslations("app");
  return (
    <form onSubmit={(e) => { e.preventDefault(); p.onSubmit(); }} className="space-y-4">
      <div className="space-y-1.5"><Label htmlFor="client-name">{t("nameLabel")}</Label><Input id="client-name" dir="auto" value={p.name} onChange={(e) => p.onName(e.target.value)} placeholder={t("namePlaceholder")} maxLength={64} autoFocus /></div>
      <div className="space-y-1.5"><Label htmlFor="client-note">{t("noteLabel")}</Label><textarea id="client-note" dir="auto" rows={3} value={p.note} onChange={(e) => p.onNote(e.target.value)} placeholder={t("notePlaceholder")} maxLength={500} className={TEXTAREA} /></div>
      {p.error && <Alert variant="destructive"><AlertTitle>{p.error}</AlertTitle></Alert>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={p.busy} onClick={p.onCancel}>{ta("cancel")}</Button>
        <Button type="submit" disabled={p.busy || !canSaveEdit(p.client, p.name, p.note)}>{t("save")}</Button>
      </div>
    </form>
  );
}

export interface ClientHeaderProps extends Omit<ClientEditFormProps, "onSubmit" | "onCancel"> {
  ownerLast4: string | null; editOpen: boolean;
  onEditOpen: (open: boolean) => void; onSave: () => void; onDelete: () => void;
}

/** The page's head is the client: name, note, who pays; Edit opens the dialog, the ⋯ menu holds Delete. */
export function ClientHeader(p: ClientHeaderProps) {
  const t = useTranslations("clients");
  const ta = useTranslations("app");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { client } = p;
  return (
    <div className="flex flex-wrap items-start gap-4">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 dir="auto" className="min-w-0 text-2xl font-semibold tracking-tight break-words">{client.name}</h1>
          <PayerChip payer={client.payer} clientLast4={client.keyLast4} ownerLast4={p.ownerLast4} />
        </div>
        {client.note && <p dir="auto" className="w-fit max-w-full text-sm whitespace-pre-line text-muted-foreground">{client.note}</p>}
      </div>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" disabled={p.busy} onClick={() => p.onEditOpen(true)}><Pencil />{t("edit")}</Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" aria-label={t("moreActions")}><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem variant="destructive" disabled={p.busy} onSelect={() => setConfirmDelete(true)}>{t("delete")}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* No closing mid-save: a failure must land in the open dialog, not in one the next open clears. */}
      <Dialog open={p.editOpen} onOpenChange={(open) => { if (open || !p.busy) p.onEditOpen(open); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("editTitle")}</DialogTitle><DialogDescription>{t("editText")}</DialogDescription></DialogHeader>
          <ClientEditForm {...p} onSubmit={p.onSave} onCancel={() => p.onEditOpen(false)} />
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>{t("delete")}</AlertDialogTitle><AlertDialogDescription>{t("confirmDelete", { name: client.name })}</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>{ta("cancel")}</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={p.onDelete}>{t("delete")}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

