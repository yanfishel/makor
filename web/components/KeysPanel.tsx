"use client";
import { KeyRound, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/EmptyState";
import { KeyReveal } from "@/components/KeyReveal";
import { PageHeader } from "@/components/PageHeader";
import { canCreateKey, filterKeys, keyCreateUrl, keyRevokeUrl, targetForFilter, type KeyTarget, type ListedKey } from "@/components/keys-state";
import { ApiError, api, jsonBody } from "@/lib/client-api";
import { cn } from "@/lib/utils";

type ClientChoice = { id: string; name: string };

/** A native select in the shadcn trigger's clothes (as the documents filters). */
const SELECT_CLASS = "h-8 w-full appearance-none rounded-lg border border-input bg-transparent pe-7 ps-2.5 text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";
const Chevron = () => <svg className="pointer-events-none absolute end-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>;

export interface KeyCreateFormProps {
  /** The live clients a key can be issued for; null for a user, who issues only their own. */
  clients: ClientChoice[] | null;
  name: string; target: KeyTarget; error: string | null; busy: boolean;
  onName: (v: string) => void; onTarget: (v: KeyTarget) => void; onSubmit: () => void; onCancel: () => void;
}

/**
 * The New key dialog's body. An owner must say who uses the key — nothing is chosen until they do: a key of their own
 * reads their documents and changes their settings, so it says so in a warning; a client's reads only that client's.
 */
export function KeyCreateForm(p: KeyCreateFormProps) {
  const t = useTranslations("keys");
  const ta = useTranslations("app");
  // Only a list makes an owner: an answer without one (an older server) is a user's, never an owner's with no clients.
  const owner = Array.isArray(p.clients);
  return (
    <form onSubmit={(e) => { e.preventDefault(); p.onSubmit(); }} className="space-y-4">
      <div className="space-y-1.5"><Label htmlFor="key-name">{t("nameLabel")}</Label><Input id="key-name" value={p.name} onChange={(e) => p.onName(e.target.value)} placeholder={t("namePlaceholder")} maxLength={64} autoFocus /></div>
      {owner && (
        <div className="space-y-1.5">
          <Label htmlFor="key-target">{t("forLabel")}</Label>
          <span className="relative block">
            <select id="key-target" name="target" value={p.target} onChange={(e) => p.onTarget(e.target.value)} className={SELECT_CLASS}>
              <option value="" disabled>{t("forPlaceholder")}</option>
              <option value="self">{t("forSelf")}</option>
              {(p.clients ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <Chevron />
          </span>
          {p.target === "self" && <Alert variant="destructive" className="py-2"><AlertDescription>{t("selfWarning")}</AlertDescription></Alert>}
          {p.target && p.target !== "self" && <p className="text-xs text-muted-foreground">{t("clientHint")}</p>}
        </div>
      )}
      {p.error && <Alert variant="destructive"><AlertTitle>{p.error}</AlertTitle></Alert>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={p.busy} onClick={p.onCancel}>{ta("cancel")}</Button>
        <Button type="submit" disabled={p.busy || !canCreateKey(p.name, p.target, owner)}>{t("create")}</Button>
      </div>
    </form>
  );
}

export interface KeysViewProps {
  keys: ListedKey[] | null; clients: ClientChoice[] | null;
  filter: string; onFilter: (v: string) => void;
  fresh: string | null; error: string | null; onNew: () => void; onRevoke: (k: ListedKey) => void;
}

/** The keys page, pure over its props: its head with New key, an owner's client filter, the shown-once token and the list. */
export function KeysView(p: KeysViewProps) {
  const t = useTranslations("keys");
  const ta = useTranslations("app");
  const tr = useTranslations("reports");
  // Only a list makes an owner: an answer without one (an older server) is a user's, never an owner's with no clients.
  const owner = Array.isArray(p.clients);
  // The filter offers own keys, the live clients and any deleted client whose keys are still listed.
  const listed = new Map<string, { name: string; deleted: boolean }>();
  for (const c of p.clients ?? []) listed.set(c.id, { name: c.name, deleted: false });
  for (const k of p.keys ?? []) if (k.clientId && !listed.has(k.clientId)) listed.set(k.clientId, { name: k.clientName ?? k.clientId, deleted: Boolean(k.clientDeleted) });
  const shown = p.keys && filterKeys(p.keys, p.filter);
  return (
    <div className="space-y-6">
      <PageHeader title={t("title")} description={t("intro")} actions={<Button type="button" onClick={p.onNew}><Plus />{t("new")}</Button>} />
      {owner && (
        <label className="flex max-w-xs flex-col gap-1 text-xs text-muted-foreground"><span>{t("colClient")}</span>
          <span className="relative">
            <select name="client" value={p.filter} onChange={(e) => p.onFilter(e.target.value)} className={SELECT_CLASS} aria-label={t("colClient")}>
              <option value="">{t("allKeys")}</option>
              <option value="own">{t("ownKeys")}</option>
              {[...listed].map(([id, c]) => <option key={id} value={id}>{c.deleted ? `${c.name} (${tr("deletedClient")})` : c.name}</option>)}
            </select>
            <Chevron />
          </span>
        </label>
      )}
      {p.error && <Alert variant="destructive"><AlertTitle>{p.error}</AlertTitle></Alert>}
      {p.fresh && (
        <Alert className="border-success/30 bg-success/5">
          <KeyRound />
          <AlertTitle>{t("shownOnce")}</AlertTitle>
          <AlertDescription className="w-full space-y-3"><KeyReveal value={p.fresh} labels={{ copy: ta("copy"), copied: ta("copied") }} /></AlertDescription>
        </Alert>
      )}
      {shown === null ? <div className="space-y-2"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
        : shown.length === 0 ? <EmptyState title={t("empty")} silhouette="other" /> : (
        <div className="overflow-x-auto border-t border-foreground">
          <Table>
            <TableHeader><TableRow><TableHead>{t("colName")}</TableHead>{owner && <TableHead>{t("colClient")}</TableHead>}<TableHead>{t("colPrefix")}</TableHead><TableHead>{t("colCreated")}</TableHead><TableHead>{t("colLastUsed")}</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>{shown.map((k) => (
              <TableRow key={k.id} className={cn(k.revokedAt && "text-muted-foreground line-through")}>
                <TableCell>{k.name}</TableCell>
                {owner && (
                  <TableCell className="whitespace-nowrap">
                    {k.clientId
                      ? <span className="inline-flex items-center gap-1.5"><span dir="auto" className="inline-block max-w-40 truncate align-bottom">{k.clientName}</span>{k.clientDeleted && <Badge variant="outline" className="shrink-0 rounded-sm text-muted-foreground">{tr("deletedClient")}</Badge>}</span>
                      : <span className="text-muted-foreground">{t("ownKey")}</span>}
                  </TableCell>
                )}
                <TableCell className="font-mono text-xs" dir="ltr" lang="en">{k.prefix}…</TableCell>
                <TableCell><span dir="ltr" lang="en">{k.createdAt.slice(0, 10)}</span></TableCell>
                <TableCell><span dir="ltr" lang="en">{k.lastUsedAt?.slice(0, 16).replace("T", " ") ?? "—"}</span></TableCell>
                <TableCell className="text-end">
                  {!k.revokedAt && (
                    <AlertDialog>
                      <AlertDialogTrigger asChild><Button variant="ghost" size="sm" className="text-destructive">{t("revoke")}</Button></AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader><AlertDialogTitle>{t("revoke")}</AlertDialogTitle><AlertDialogDescription>{t("confirmRevoke")}</AlertDialogDescription></AlertDialogHeader>
                        <AlertDialogFooter><AlertDialogCancel>{ta("cancel")}</AlertDialogCancel><AlertDialogAction onClick={() => p.onRevoke(k)}>{t("revoke")}</AlertDialogAction></AlertDialogFooter>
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

const ERRORS = ["KEY_LIMIT", "INVALID_NAME"];

export function KeysPanel() {
  const t = useTranslations("keys");
  const [keys, setKeys] = useState<ListedKey[] | null>(null);
  const [clients, setClients] = useState<ClientChoice[] | null>(null);
  const [filter, setFilter] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [target, setTarget] = useState<KeyTarget>("");
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    try { const body = await api<{ keys: ListedKey[]; clients: ClientChoice[] | null }>("/api/keys"); setKeys(body.keys); setClients(Array.isArray(body.clients) ? body.clients : null); }
    catch { setError(t("loadFailed")); }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch once on mount; `load` only closes over the stable setters plus `t`
  useEffect(() => { void load(); }, []);
  /** Every open starts clean, on the filter's client (or yourself for own keys) — else nothing chosen. */
  const openNew = () => { setName(""); setTarget(targetForFilter(filter, clients ?? [])); setFormError(null); setOpen(true); };
  async function create() {
    setFormError(null); setBusy(true);
    try {
      const made = await api<{ token: string }>(keyCreateUrl(target), jsonBody("POST", { name: name.trim() }));
      setFresh(made.token); setOpen(false); void load();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : undefined;
      setFormError(code && ERRORS.includes(code) ? t(`errors.${code}`) : t("createFailed"));
    } finally { setBusy(false); }
  }
  async function revoke(k: ListedKey) {
    setError(null);
    try { await api(keyRevokeUrl(k), { method: "DELETE" }); void load(); }
    catch { setError(t("revokeFailed")); }
  }
  return (
    <>
      <KeysView keys={keys} clients={clients} filter={filter} onFilter={setFilter} fresh={fresh} error={error} onNew={openNew} onRevoke={(k) => void revoke(k)} />
      <Dialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("newTitle")}</DialogTitle><DialogDescription>{t("newText")}</DialogDescription></DialogHeader>
          <KeyCreateForm clients={clients} name={name} target={target} error={formError} busy={busy} onName={setName} onTarget={setTarget} onSubmit={() => void create()} onCancel={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}
