"use client";
import { KeyRound, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { KeyReveal } from "@/components/KeyReveal";
import { PayerChip } from "@/components/clients/PayerChip";
import type { ClientListItem } from "@/components/clients/ClientsPanel";
import { useRouter } from "@/i18n/routing";
import { ApiError, api, jsonBody } from "@/lib/client-api";
import type { ApiKeyMeta } from "@/lib/api-keys";
import { cn } from "@/lib/utils";

type Detail = ClientListItem & { keys: ApiKeyMeta[] };
const ERRORS = ["INVALID_NAME", "INVALID_NOTE", "KEY_LIMIT", "ANTHROPIC_KEY_INVALID", "ANTHROPIC_UNREACHABLE"];

export function ClientDetail({ id }: { id: string }) {
  const t = useTranslations("clients");
  const tk = useTranslations("keys");
  const ta = useTranslations("app");
  const router = useRouter();
  const [client, setClient] = useState<Detail | null>(null);
  const [ownerLast4, setOwnerLast4] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [keyInput, setKeyInput] = useState("");
  const [keyName, setKeyName] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [c, list] = await Promise.all([api<Detail>(`/api/clients/${id}`), api<{ owner_key_last4: string | null }>("/api/clients")]);
      setClient(c); setOwnerLast4(list.owner_key_last4);
      setName(c.name); setNote(c.note ?? "");
    } catch { setFailed(true); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  /** One mutation with the shared busy/error handling; the page is reloaded on success. */
  async function run(action: () => Promise<void>, failure: string) {
    setError(null); setBusy(true);
    try { await action(); await load(); }
    catch (err) {
      const code = err instanceof ApiError ? err.code : undefined;
      setError(code && ERRORS.includes(code) ? t(`errors.${code}`) : failure);
    } finally { setBusy(false); }
  }

  const save = () => run(async () => { await api(`/api/clients/${id}`, jsonBody("PATCH", { name, note })); toast.success(t("saved")); }, t("saveFailed"));
  const setKey = () => run(async () => { await api(`/api/clients/${id}/anthropic-key`, jsonBody("PUT", { key: keyInput.trim() })); setKeyInput(""); toast.success(t("saved")); }, t("keyFailed"));
  const removeKey = () => run(async () => { await api(`/api/clients/${id}/anthropic-key`, { method: "DELETE" }); toast.success(t("saved")); }, t("keyFailed"));
  const createKey = () => run(async () => {
    const made = await api<{ token: string }>(`/api/clients/${id}/keys`, jsonBody("POST", { name: keyName }));
    setFresh(made.token); setKeyName("");
  }, tk("createFailed"));
  const revoke = (keyId: string) => run(async () => { await api(`/api/clients/${id}/keys/${keyId}`, { method: "DELETE" }); }, tk("revokeFailed"));
  async function remove() {
    setError(null); setBusy(true);
    try { await api(`/api/clients/${id}`, { method: "DELETE" }); toast.success(t("deleted")); router.push("/app/clients"); }
    catch { setError(t("deleteFailed")); setBusy(false); }
  }

  if (failed) return <Alert variant="destructive"><AlertTitle>{t("loadFailed")}</AlertTitle></Alert>;
  if (!client) return <div className="space-y-2"><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" /></div>;
  const copy = { copy: ta("copy"), copied: ta("copied") };
  const dirty = name.trim() !== client.name || (note.trim() || null) !== client.note;
  return (
    <div className="space-y-6">
      {error && <Alert variant="destructive"><AlertTitle>{error}</AlertTitle></Alert>}

      <Card size="sm"><CardHeader><CardTitle>{t("details")}</CardTitle></CardHeader><CardContent>
        <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="flex flex-wrap gap-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("namePlaceholder")} aria-label={t("namePlaceholder")} maxLength={64} className="max-w-xs" />
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("notePlaceholder")} aria-label={t("notePlaceholder")} maxLength={500} className="max-w-md" />
          <Button type="submit" disabled={busy || !name.trim() || !dirty}>{t("save")}</Button>
        </form>
      </CardContent></Card>

      <Card size="sm"><CardHeader><CardTitle className="flex flex-wrap items-center gap-2">{t("anthropicKey")}<PayerChip payer={client.payer} clientLast4={client.keyLast4} ownerLast4={ownerLast4} /></CardTitle></CardHeader><CardContent className="space-y-3">
        <p className="text-[13px] text-muted-foreground">{t(client.keyLast4 ? "keyIntroSet" : "keyIntro")}</p>
        {client.keyLast4 && <p className="text-sm">{t("keySaved", { last4: client.keyLast4 })}</p>}
        <form onSubmit={(e) => { e.preventDefault(); void setKey(); }} className="flex flex-wrap gap-2">
          <Input type="password" autoComplete="off" value={keyInput} onChange={(e) => setKeyInput(e.target.value)} placeholder={t("keyPlaceholder")} aria-label={t("anthropicKey")} dir="ltr" className="max-w-xs font-mono" />
          <Button type="submit" disabled={busy || !keyInput.trim()}>{t(client.keyLast4 ? "keyReplace" : "keySave")}</Button>
          {client.keyLast4 && <Button type="button" variant="outline" disabled={busy} onClick={() => void removeKey()}>{t("keyRemove")}</Button>}
        </form>
      </CardContent></Card>

      <Card size="sm"><CardHeader><CardTitle>{t("apiKeys")}</CardTitle></CardHeader><CardContent className="space-y-4">
        <p className="text-[13px] text-muted-foreground">{t("apiKeysIntro")}</p>
        <form onSubmit={(e) => { e.preventDefault(); void createKey(); }} className="flex flex-wrap gap-2">
          <Input value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder={tk("namePlaceholder")} aria-label={tk("namePlaceholder")} maxLength={64} className="max-w-xs" />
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
                  <TableCell className="font-mono text-xs" dir="ltr">{k.prefix}…</TableCell>
                  <TableCell><span dir="ltr">{k.createdAt.slice(0, 10)}</span></TableCell>
                  <TableCell><span dir="ltr">{k.lastUsedAt?.slice(0, 16).replace("T", " ") ?? "—"}</span></TableCell>
                  <TableCell className="text-end">
                    {!k.revokedAt && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild><Button variant="ghost" size="sm" className="text-destructive">{tk("revoke")}</Button></AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader><AlertDialogTitle>{tk("revoke")}</AlertDialogTitle><AlertDialogDescription>{tk("confirmRevoke")}</AlertDialogDescription></AlertDialogHeader>
                          <AlertDialogFooter><AlertDialogCancel>{ta("cancel")}</AlertDialogCancel><AlertDialogAction onClick={() => void revoke(k.id)}>{tk("revoke")}</AlertDialogAction></AlertDialogFooter>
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
            <AlertDialogFooter><AlertDialogCancel>{ta("cancel")}</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={() => void remove()}>{t("delete")}</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}
