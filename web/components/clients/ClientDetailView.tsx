"use client";
import { KeyRound, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { KeyReveal } from "@/components/KeyReveal";
import { PayerChip } from "@/components/clients/PayerChip";
import type { Detail } from "@/components/clients/client-detail-state";
import { cn } from "@/lib/utils";

export interface ClientDetailViewProps {
  client: Detail; ownerLast4: string | null;
  /** The client's report card, between the details and the keys (it fetches on its own). */
  report?: ReactNode;
  name: string; note: string; keyInput: string; keyName: string; fresh: string | null; error: string | null; busy: boolean;
  onName: (v: string) => void; onNote: (v: string) => void; onKeyInput: (v: string) => void; onKeyName: (v: string) => void;
  onSave: () => void; onSetKey: () => void; onRemoveKey: () => void; onCreateKey: () => void; onRevoke: (keyId: string) => void; onDelete: () => void;
}

/** The client page's markup, pure over its props: the state, and the calls that change it, live in `ClientDetail`. */
export function ClientDetailView(p: ClientDetailViewProps) {
  const t = useTranslations("clients");
  const tk = useTranslations("keys");
  const ta = useTranslations("app");
  const { client, ownerLast4, name, note, keyInput, keyName, fresh, error, busy } = p;
  const copy = { copy: ta("copy"), copied: ta("copied") };
  const dirty = name.trim() !== client.name || (note.trim() || null) !== client.note;
  return (
    <div className="space-y-6">
      {error && <Alert variant="destructive"><AlertTitle>{error}</AlertTitle></Alert>}

      <Card size="sm"><CardHeader><CardTitle>{t("details")}</CardTitle></CardHeader><CardContent>
        <form onSubmit={(e) => { e.preventDefault(); p.onSave(); }} className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5"><Label htmlFor="client-name">{t("nameLabel")}</Label><Input id="client-name" value={name} onChange={(e) => p.onName(e.target.value)} placeholder={t("namePlaceholder")} maxLength={64} className="w-64" /></div>
          <div className="space-y-1.5"><Label htmlFor="client-note">{t("noteLabel")}</Label><Input id="client-note" value={note} onChange={(e) => p.onNote(e.target.value)} placeholder={t("notePlaceholder")} maxLength={500} className="w-96 max-w-full" /></div>
          <Button type="submit" disabled={busy || !name.trim() || !dirty}>{t("save")}</Button>
        </form>
      </CardContent></Card>

      {p.report}

      <Card size="sm"><CardHeader><CardTitle className="flex flex-wrap items-center gap-2">{t("anthropicKey")}<PayerChip payer={client.payer} clientLast4={client.keyLast4} ownerLast4={ownerLast4} /></CardTitle></CardHeader><CardContent className="space-y-3">
        <p className="text-[13px] text-muted-foreground">{t(client.keyLast4 ? "keyIntroSet" : "keyIntro")}</p>
        {client.keyLast4 && <p className="text-sm">{t("keySaved", { last4: client.keyLast4 })}</p>}
        <form onSubmit={(e) => { e.preventDefault(); p.onSetKey(); }} className="flex flex-wrap gap-2">
          <Input type="password" autoComplete="off" value={keyInput} onChange={(e) => p.onKeyInput(e.target.value)} placeholder={t("keyPlaceholder")} aria-label={t("anthropicKey")} dir="ltr" lang="en" className="max-w-xs font-mono" />
          <Button type="submit" disabled={busy || !keyInput.trim()}>{t(client.keyLast4 ? "keyReplace" : "keySave")}</Button>
          {client.keyLast4 && <Button type="button" variant="outline" disabled={busy} onClick={() => p.onRemoveKey()}>{t("keyRemove")}</Button>}
        </form>
      </CardContent></Card>

      <Card size="sm"><CardHeader><CardTitle>{t("apiKeys")}</CardTitle></CardHeader><CardContent className="space-y-4">
        <p className="text-[13px] text-muted-foreground">{t("apiKeysIntro")}</p>
        <form onSubmit={(e) => { e.preventDefault(); p.onCreateKey(); }} className="flex flex-wrap gap-2">
          <Input value={keyName} onChange={(e) => p.onKeyName(e.target.value)} placeholder={tk("namePlaceholder")} aria-label={tk("namePlaceholder")} maxLength={64} className="max-w-xs" />
          <Button type="submit" disabled={busy || !keyName.trim()}><Plus />{tk("create")}</Button>
        </form>
        {fresh && (
          <Alert className="border-success/30 bg-success/5">
            <KeyRound />
            <AlertTitle>{tk("shownOnce")}</AlertTitle>
            <AlertDescription className="w-full space-y-3"><KeyReveal value={fresh} labels={copy} /></AlertDescription>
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
      </CardContent></Card>

      <div className="flex justify-end">
        <AlertDialog>
          <AlertDialogTrigger asChild><Button variant="outline" className="text-destructive" disabled={busy}>{t("delete")}</Button></AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader><AlertDialogTitle>{t("delete")}</AlertDialogTitle><AlertDialogDescription>{t("confirmDelete", { name: client.name })}</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel>{ta("cancel")}</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={() => p.onDelete()}>{t("delete")}</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}
