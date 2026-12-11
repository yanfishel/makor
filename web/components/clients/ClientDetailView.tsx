"use client";
import { KeyRound, Plus } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslations } from "next-intl";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { KeyReveal } from "@/components/KeyReveal";
import { LineTab, LineTabs, LineTabsContent, LineTabsList } from "@/components/LineTabs";
import { ClientDeleteDialog, ClientHeader } from "@/components/clients/ClientHeader";
import type { Detail } from "@/components/clients/client-detail-state";
import { CLIENT_TABS, type ClientTab } from "@/components/clients/client-tabs";
import { cn } from "@/lib/utils";

export interface ClientDetailViewProps {
  client: Detail; ownerLast4: string | null;
  /** The period field: in the header, opposite the name, while a tab that reads it (report, documents) shows. */
  period: ReactNode;
  /** The report and documents tabs' content (each fetches on its own). Both stay mounted while another tab shows, so
   * the figures and the page of documents survive a switch. */
  report: ReactNode; documents: ReactNode;
  tab: ClientTab; onTab: (tab: ClientTab) => void;
  keyName: string; fresh: string | null; error: string | null; busy: boolean; keyFormOpen: boolean;
  onKeyFormOpen: (open: boolean) => void; onKeyName: (v: string) => void; onCreateKey: () => void; onRevoke: (keyId: string) => void; onDelete: () => void;
}

/** The client page's markup, pure over its props: the state, and the calls that change it, live in `ClientDetail`. */
export function ClientDetailView(p: ClientDetailViewProps) {
  const t = useTranslations("clients");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { client, error, tab } = p;
  const label: Record<ClientTab, string> = { report: t("tabReport"), documents: t("tabDocuments"), keys: t("tabKeys", { n: client.activeKeys }) };
  return (
    <div className="space-y-6">
      <ClientHeader client={client} ownerLast4={p.ownerLast4} actions={tab === "keys" ? undefined : p.period} />
      {error && <Alert variant="destructive"><AlertTitle>{error}</AlertTitle></Alert>}
      <LineTabs value={tab} onValueChange={(v) => p.onTab(v as ClientTab)} className="gap-6">
        <LineTabsList>{CLIENT_TABS.map((k) => <LineTab key={k} value={k}>{label[k]}</LineTab>)}</LineTabsList>
        <LineTabsContent value="report" forceMount className="data-[state=inactive]:hidden">{p.report}</LineTabsContent>
        <LineTabsContent value="documents" forceMount className="data-[state=inactive]:hidden">{p.documents}</LineTabsContent>
        <LineTabsContent value="keys"><KeysTab {...p} /></LineTabsContent>
      </LineTabs>
      <div className="flex justify-end border-t border-border pt-6">
        <Button type="button" variant="outline" className="text-destructive" disabled={p.busy} onClick={() => setConfirmDelete(true)}>{t("delete")}</Button>
        <ClientDeleteDialog open={confirmDelete} name={client.name} onOpenChange={setConfirmDelete} onConfirm={p.onDelete} />
      </div>
    </div>
  );
}

/** A client's keys: the active ones, the revoked behind "Show revoked (N)" — history, not something to act on. */
function KeysTab(p: ClientDetailViewProps) {
  const t = useTranslations("clients");
  const tk = useTranslations("keys");
  const ta = useTranslations("app");
  const { client, fresh, busy } = p;
  const [showRevoked, setShowRevoked] = useState(false);
  const revoked = client.keys.filter((k) => k.revokedAt).length;
  const listed = showRevoked ? client.keys : client.keys.filter((k) => !k.revokedAt);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted-foreground">{t("apiKeysIntro")}</p>
        {!p.keyFormOpen && <Button type="button" disabled={busy} onClick={() => p.onKeyFormOpen(true)}><Plus />{t("newKey")}</Button>}
      </div>
      {p.keyFormOpen && (
        <form onSubmit={(e) => { e.preventDefault(); p.onCreateKey(); }} className="flex flex-wrap gap-2">
          <Input value={p.keyName} onChange={(e) => p.onKeyName(e.target.value)} placeholder={tk("namePlaceholder")} aria-label={tk("namePlaceholder")} maxLength={64} className="max-w-xs" autoFocus />
          <Button type="submit" disabled={busy || !p.keyName.trim()}>{tk("create")}</Button>
          <Button type="button" variant="outline" onClick={() => p.onKeyFormOpen(false)}>{ta("cancel")}</Button>
        </form>
      )}
      {fresh && (
        <Alert className="border-success/30 bg-success/5">
          <KeyRound />
          <AlertTitle>{tk("shownOnce")}</AlertTitle>
          <AlertDescription className="w-full space-y-3"><KeyReveal value={fresh} labels={{ copy: ta("copy"), copied: ta("copied") }} /></AlertDescription>
        </Alert>
      )}
      {listed.length === 0 ? <p className="text-sm text-muted-foreground">{client.keys.length > 0 ? t("noActiveKeys") : tk("empty")}</p> : (
        <div className="overflow-x-auto border-t border-foreground">
          <Table>
            <TableHeader><TableRow><TableHead>{tk("colName")}</TableHead><TableHead>{tk("colPrefix")}</TableHead><TableHead>{tk("colCreated")}</TableHead><TableHead>{tk("colLastUsed")}</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>{listed.map((k) => (
              <TableRow key={k.id} className={cn(k.revokedAt && "text-muted-foreground line-through")}>
                <TableCell>{k.name}</TableCell>
                <TableCell className="font-mono text-xs" dir="ltr" lang="en">{k.prefix}…</TableCell>
                <TableCell><span dir="ltr" lang="en">{k.createdAt.slice(0, 10)}</span></TableCell>
                <TableCell><span dir="ltr" lang="en">{k.lastUsedAt?.slice(0, 16).replace("T", " ") ?? "—"}</span></TableCell>
                <TableCell className="text-end">
                  {!k.revokedAt && (
                    <AlertDialog>
                      <AlertDialogTrigger asChild><Button variant="ghost" size="sm" className="text-destructive">{tk("revoke")}</Button></AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader><AlertDialogTitle>{tk("revoke")}</AlertDialogTitle><AlertDialogDescription>{tk("confirmRevoke")}</AlertDialogDescription></AlertDialogHeader>
                        <AlertDialogFooter><AlertDialogCancel>{ta("cancel")}</AlertDialogCancel><AlertDialogAction onClick={() => p.onRevoke(k.id)}>{tk("revoke")}</AlertDialogAction></AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        </div>
      )}
      {revoked > 0 && <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => setShowRevoked((v) => !v)}>{showRevoked ? t("hideRevoked") : t("showRevoked", { n: revoked })}</Button>}
    </div>
  );
}
