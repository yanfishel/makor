"use client";
import { KeyRound, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { KeyReveal } from "@/components/KeyReveal";
import { LineTab, LineTabs, LineTabsContent, LineTabsList } from "@/components/LineTabs";
import { ClientHeader } from "@/components/clients/ClientHeader";
import { PayerChip } from "@/components/clients/PayerChip";
import type { Detail } from "@/components/clients/client-detail-state";
import { CLIENT_TABS, type ClientTab } from "@/components/clients/client-tabs";
import { cn } from "@/lib/utils";

export interface ClientDetailViewProps {
  client: Detail; ownerLast4: string | null;
  /** The report tab's content (it fetches on its own). It stays mounted while another tab shows, so its period and figures survive. */
  report: ReactNode;
  tab: ClientTab; onTab: (tab: ClientTab) => void;
  name: string; note: string; keyInput: string; keyName: string; fresh: string | null; error: string | null; editError: string | null; busy: boolean;
  editOpen: boolean; keyFormOpen: boolean; anthropicFormOpen: boolean;
  onEditOpen: (open: boolean) => void; onKeyFormOpen: (open: boolean) => void; onAnthropicFormOpen: (open: boolean) => void;
  onName: (v: string) => void; onNote: (v: string) => void; onKeyInput: (v: string) => void; onKeyName: (v: string) => void;
  onSave: () => void; onSetKey: () => void; onRemoveKey: () => void; onCreateKey: () => void; onRevoke: (keyId: string) => void; onDelete: () => void;
}

/** The client page's markup, pure over its props: the state, and the calls that change it, live in `ClientDetail`. */
export function ClientDetailView(p: ClientDetailViewProps) {
  const t = useTranslations("clients");
  const { client, error, tab } = p;
  const label: Record<ClientTab, string> = { report: t("tabReport"), keys: t("tabKeys", { n: client.activeKeys }), anthropic: t("tabAnthropic") };
  return (
    <div className="space-y-6">
      <ClientHeader client={client} ownerLast4={p.ownerLast4} name={p.name} note={p.note} error={p.editError} busy={p.busy} editOpen={p.editOpen}
        onName={p.onName} onNote={p.onNote} onEditOpen={p.onEditOpen} onSave={p.onSave} onDelete={p.onDelete} />
      {error && <Alert variant="destructive"><AlertTitle>{error}</AlertTitle></Alert>}
      <LineTabs value={tab} onValueChange={(v) => p.onTab(v as ClientTab)} className="gap-6">
        <LineTabsList>{CLIENT_TABS.map((k) => <LineTab key={k} value={k}>{label[k]}</LineTab>)}</LineTabsList>
        <LineTabsContent value="report" forceMount className="data-[state=inactive]:hidden">{p.report}</LineTabsContent>
        <LineTabsContent value="keys"><KeysTab {...p} /></LineTabsContent>
        <LineTabsContent value="anthropic"><AnthropicTab {...p} /></LineTabsContent>
      </LineTabs>
    </div>
  );
}

function KeysTab(p: ClientDetailViewProps) {
  const t = useTranslations("clients");
  const tk = useTranslations("keys");
  const ta = useTranslations("app");
  const { client, fresh, busy } = p;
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
      {client.keys.length === 0 ? <p className="text-sm text-muted-foreground">{tk("empty")}</p> : (
        <div className="overflow-x-auto border-t border-foreground">
          <Table>
            <TableHeader><TableRow><TableHead>{tk("colName")}</TableHead><TableHead>{tk("colPrefix")}</TableHead><TableHead>{tk("colCreated")}</TableHead><TableHead>{tk("colLastUsed")}</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>{client.keys.map((k) => (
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
    </div>
  );
}

function AnthropicTab(p: ClientDetailViewProps) {
  const t = useTranslations("clients");
  const ta = useTranslations("app");
  const { client, busy } = p;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <PayerChip payer={client.payer} clientLast4={client.keyLast4} ownerLast4={p.ownerLast4} />
        {client.keyLast4 && <span>{t("keySaved", { last4: client.keyLast4 })}</span>}
      </div>
      <p className="max-w-2xl text-[13px] text-muted-foreground">{t(client.keyLast4 ? "keyIntroSet" : "keyIntro")}</p>
      {p.anthropicFormOpen ? (
        <form onSubmit={(e) => { e.preventDefault(); p.onSetKey(); }} className="flex flex-wrap gap-2">
          <Input type="password" autoComplete="off" value={p.keyInput} onChange={(e) => p.onKeyInput(e.target.value)} placeholder={t("keyPlaceholder")} aria-label={t("anthropicKey")} dir="ltr" lang="en" className="max-w-xs font-mono" autoFocus />
          <Button type="submit" disabled={busy || !p.keyInput.trim()}>{t(client.keyLast4 ? "keyReplace" : "keySave")}</Button>
          <Button type="button" variant="outline" onClick={() => p.onAnthropicFormOpen(false)}>{ta("cancel")}</Button>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={busy} onClick={() => p.onAnthropicFormOpen(true)}>{t(client.keyLast4 ? "keyReplace" : "setKey")}</Button>
          {client.keyLast4 && (
            <AlertDialog>
              <AlertDialogTrigger asChild><Button type="button" variant="outline" disabled={busy}>{t("keyRemove")}</Button></AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader><AlertDialogTitle>{t("keyRemove")}</AlertDialogTitle><AlertDialogDescription>{t("confirmRemoveKey")}</AlertDialogDescription></AlertDialogHeader>
                <AlertDialogFooter><AlertDialogCancel>{ta("cancel")}</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={p.onRemoveKey}>{t("keyRemove")}</AlertDialogAction></AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      )}
    </div>
  );
}
