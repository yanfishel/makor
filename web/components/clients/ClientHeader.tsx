"use client";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PayerChip } from "@/components/clients/PayerChip";
import type { ClientListItem } from "@/components/clients/ClientsPanel";
import { canSaveEdit, type ClientEdit, type Detail } from "@/components/clients/client-detail-state";
import { useOpenerFocus } from "@/components/focus-return";

/** The same look as `Input`, for the note's few lines (the ui kit has no textarea). */
const TEXTAREA = "w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 md:text-sm dark:bg-input/30";

export interface ClientEditFormProps {
  /** The client as saved; a new client is `{ name: "", note: null, keyLast4: null }`. */
  client: Pick<ClientListItem, "name" | "note" | "keyLast4">;
  edit: ClientEdit; onEdit: (patch: Partial<ClientEdit>) => void;
  error: string | null; busy: boolean; submitLabel: string; onSubmit: () => void; onCancel: () => void;
}

/**
 * The client dialog's body, for a new client and an edit alike: name, note and the client's own Anthropic key. A saved
 * key shows by its last four with Remove, which only marks it (Undo takes the mark back); one Save applies it all.
 * What was typed stays, and so does the error, until the save succeeds or the dialog is closed.
 */
export function ClientEditForm(p: ClientEditFormProps) {
  const t = useTranslations("clients");
  const ta = useTranslations("app");
  const { client, edit } = p;
  return (
    <form onSubmit={(e) => { e.preventDefault(); p.onSubmit(); }} className="space-y-4">
      <div className="space-y-1.5"><Label htmlFor="client-name">{t("nameLabel")}</Label><Input id="client-name" dir="auto" value={edit.name} onChange={(e) => p.onEdit({ name: e.target.value })} placeholder={t("namePlaceholder")} maxLength={64} /></div>
      <div className="space-y-1.5"><Label htmlFor="client-note">{t("noteLabel")}</Label><textarea id="client-note" dir="auto" rows={3} value={edit.note} onChange={(e) => p.onEdit({ note: e.target.value })} placeholder={t("notePlaceholder")} maxLength={500} className={TEXTAREA} /></div>
      <div className="space-y-1.5">
        <Label htmlFor="client-key">{t("keyLabel")}</Label>
        {client.keyLast4 && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {edit.removeKey
              ? <><span className="text-muted-foreground">{t("keyWillRemove")}</span><Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => p.onEdit({ removeKey: false })}>{t("keyUndo")}</Button></>
              : <><span>{t("keySaved", { last4: client.keyLast4 })}</span><Button type="button" variant="link" size="sm" className="h-auto p-0 text-destructive" onClick={() => p.onEdit({ removeKey: true, keyInput: "" })}>{t("keyRemove")}</Button></>}
          </div>
        )}
        {!edit.removeKey && <Input id="client-key" type="password" autoComplete="new-password" dir="ltr" lang="en" value={edit.keyInput} onChange={(e) => p.onEdit({ keyInput: e.target.value })} placeholder={t("keyPlaceholder")} className="font-mono" />}
        <p className="text-xs text-muted-foreground">{t(client.keyLast4 ? "keyHintSet" : "keyHint")}</p>
      </div>
      {p.error && <Alert variant="destructive"><AlertTitle>{p.error}</AlertTitle></Alert>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={p.busy} onClick={p.onCancel}>{ta("cancel")}</Button>
        <Button type="submit" disabled={p.busy || !canSaveEdit(client, edit)}>{p.submitLabel}</Button>
      </div>
    </form>
  );
}

/** The client dialog — New client and Edit alike. It cannot close while a save is in flight: a failure must land in
 * the open dialog, not in one the next open clears. */
export function ClientEditDialog(p: ClientEditFormProps & { open: boolean; title: string; description: string; onOpenChange: (open: boolean) => void }) {
  const focus = useOpenerFocus();
  return (
    <Dialog open={p.open} onOpenChange={(open) => { if (open || !p.busy) p.onOpenChange(open); }}>
      <DialogContent {...focus}>
        <DialogHeader><DialogTitle>{p.title}</DialogTitle><DialogDescription>{p.description}</DialogDescription></DialogHeader>
        <ClientEditForm {...p} />
      </DialogContent>
    </Dialog>
  );
}

/** The delete confirmation, shared by the client page and the clients list. */
export function ClientDeleteDialog({ open, name, onOpenChange, onConfirm }: { open: boolean; name: string; onOpenChange: (open: boolean) => void; onConfirm: () => void }) {
  const t = useTranslations("clients");
  const ta = useTranslations("app");
  const focus = useOpenerFocus();
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent {...focus}>
        <AlertDialogHeader><AlertDialogTitle>{t("delete")}</AlertDialogTitle><AlertDialogDescription>{t("confirmDelete", { name })}</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>{ta("cancel")}</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={onConfirm}>{t("delete")}</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** The client page's head: the name, who pays, the note — and `actions` opposite them, as a page header carries them
 * (the period). Editing lives in the clients list. */
export function ClientHeader({ client, ownerLast4, actions }: { client: Detail; ownerLast4: string | null; actions?: ReactNode }) {
  return (
    <div data-slot="client-header" className="flex flex-wrap items-start gap-4">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 dir="auto" className="min-w-0 text-2xl font-semibold tracking-tight break-words">{client.name}</h1>
          <PayerChip payer={client.payer} clientLast4={client.keyLast4} ownerLast4={ownerLast4} />
        </div>
        {client.note && <p dir="auto" className="w-fit max-w-full text-sm whitespace-pre-line text-muted-foreground">{client.note}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}
