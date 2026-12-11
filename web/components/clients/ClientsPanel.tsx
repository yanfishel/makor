"use client";
import { MoreHorizontal, Pencil, Plus } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ReportPanel } from "@/components/reports/ReportPanel";
import { EmptyState } from "@/components/EmptyState";
import { LineTab, LineTabs, LineTabsContent, LineTabsList } from "@/components/LineTabs";
import { ClientDeleteDialog, ClientEditDialog } from "@/components/clients/ClientHeader";
import { PayerChip, type Payer } from "@/components/clients/PayerChip";
import { CLIENTS_TABS, clientsTabUrl, resolveClientsTab, type ClientsTab } from "@/components/clients/client-tabs";
import { Link, useRouter } from "@/i18n/routing";
import { toast } from "sonner";
import { ApiError, api, jsonBody } from "@/lib/client-api";
import type { ClientMeta } from "@/lib/clients";

/** A client as `GET /api/clients` lists it. */
export type ClientListItem = ClientMeta & { payer: Payer; activeKeys: number };

/** The list itself, pure: the panel around it owns the fetch and the dialogs. Each row links to its client's page and,
 * given the handlers, carries Edit and a ⋯ menu holding Delete — the same dialogs as the client's own page. */
export function ClientsTable({ clients, ownerLast4, onEdit, onDelete }: { clients: ClientListItem[]; ownerLast4: string | null; onEdit?: (c: ClientListItem) => void; onDelete?: (c: ClientListItem) => void }) {
  const t = useTranslations("clients");
  if (clients.length === 0) return <EmptyState title={t("empty")} text={t("emptyText")} silhouette="other" />;
  const actions = Boolean(onEdit || onDelete);
  return (
    <div className="overflow-x-auto border-t border-foreground">
      <Table>
        <TableHeader><TableRow>{[t("colName"), t("colPayer"), t("colKeys"), t("colCreated")].map((h) => <TableHead key={h}>{h}</TableHead>)}{actions && <TableHead />}</TableRow></TableHeader>
        <TableBody>
          {clients.map((c) => (
            <TableRow key={c.id}>
              <TableCell><Link href={`/app/clients/${c.id}`} dir="auto" className="font-medium underline-offset-4 hover:underline">{c.name}</Link>{c.note && <div dir="auto" className="w-fit max-w-xs truncate text-xs text-muted-foreground">{c.note}</div>}</TableCell>
              <TableCell><PayerChip payer={c.payer} clientLast4={c.keyLast4} ownerLast4={ownerLast4} /></TableCell>
              <TableCell className="tabular-nums">{c.activeKeys}</TableCell>
              <TableCell><span dir="ltr" lang="en">{c.createdAt.slice(0, 10)}</span></TableCell>
              {actions && (
                <TableCell className="text-end whitespace-nowrap">
                  {onEdit && <Button type="button" variant="ghost" size="sm" aria-label={t("editNamed", { name: c.name })} onClick={() => onEdit(c)}><Pencil />{t("edit")}</Button>}
                  {onDelete && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon-sm" aria-label={t("moreActionsFor", { name: c.name })}><MoreHorizontal /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end"><DropdownMenuItem variant="destructive" onSelect={() => onDelete(c)}>{t("delete")}</DropdownMenuItem></DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * The owner's full report: own documents, every client (a deleted one too while it has documents in the period, so
 * the lines add up to the total), the total, tokens, cost and the payer split, each client linked to its page. The
 * same table the admin reads about this owner on /app/reports/:ownerId.
 */
export function ClientsReport({ locale, version = 0 }: { locale: string; version?: number }) {
  const t = useTranslations("clients");
  return (
    <section className="space-y-4">
      <p className="text-[13px] text-muted-foreground">{t("reportIntro")}</p>
      <ReportPanel reportUrl="/api/reports" docsUrl="/api/reports/documents" locale={locale} perspective="self" linkClients version={version} />
    </section>
  );
}

export interface ClientsPanelViewProps {
  data: { clients: ClientListItem[]; owner_key_last4: string | null } | null; failed: boolean;
  /** The report tab's content (it fetches on its own); kept mounted while the list shows, so its period survives. */
  report: ReactNode;
  tab: ClientsTab; onTab: (tab: ClientsTab) => void;
  createOpen: boolean; onCreateOpen: (open: boolean) => void; name: string; note: string; onName: (v: string) => void; onNote: (v: string) => void;
  error: string | null; busy: boolean; onCreate: () => void;
  editing: ClientListItem | null; editError: string | null; onEdit: (c: ClientListItem) => void; onEditClose: () => void; onSave: () => void;
  deleting: ClientListItem | null; onDelete: (c: ClientListItem) => void; onDeleteClose: () => void; onConfirmDelete: () => void;
}

/** The clients page, pure over its props: the list tab (New client, the clients with their row actions) and the report tab. */
export function ClientsPanelView(p: ClientsPanelViewProps) {
  const t = useTranslations("clients");
  const ta = useTranslations("app");
  const label: Record<ClientsTab, string> = { clients: t("tabClients"), report: t("tabReport") };
  return (
    <LineTabs value={p.tab} onValueChange={(v) => p.onTab(v as ClientsTab)} className="gap-6">
      <LineTabsList>{CLIENTS_TABS.map((k) => <LineTab key={k} value={k}>{label[k]}</LineTab>)}</LineTabsList>
      <LineTabsContent value="clients" className="space-y-4">
        <div className="flex justify-end">
          <Dialog open={p.createOpen} onOpenChange={p.onCreateOpen}>
            <DialogTrigger asChild><Button><Plus />{t("new")}</Button></DialogTrigger>
            <DialogContent>
              <form onSubmit={(e) => { e.preventDefault(); p.onCreate(); }} className="space-y-4">
                <DialogHeader><DialogTitle>{t("new")}</DialogTitle><DialogDescription>{t("newText")}</DialogDescription></DialogHeader>
                <Input value={p.name} onChange={(e) => p.onName(e.target.value)} placeholder={t("namePlaceholder")} aria-label={t("namePlaceholder")} maxLength={64} autoFocus />
                <Input value={p.note} onChange={(e) => p.onNote(e.target.value)} placeholder={t("notePlaceholder")} aria-label={t("notePlaceholder")} maxLength={500} />
                {p.error && <Alert variant="destructive"><AlertTitle>{p.error}</AlertTitle></Alert>}
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => p.onCreateOpen(false)}>{ta("cancel")}</Button>
                  <Button type="submit" disabled={!p.name.trim() || p.busy}>{t("create")}</Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
        {p.failed ? <Alert variant="destructive"><AlertTitle>{t("loadFailed")}</AlertTitle></Alert>
          : p.data === null ? <div className="space-y-2"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
          : <ClientsTable clients={p.data.clients} ownerLast4={p.data.owner_key_last4} onEdit={p.onEdit} onDelete={p.onDelete} />}
      </LineTabsContent>
      <LineTabsContent value="report" forceMount className="data-[state=inactive]:hidden">{p.report}</LineTabsContent>

      {p.editing && (
        <ClientEditDialog open client={p.editing} name={p.name} note={p.note} error={p.editError} busy={p.busy}
          onName={p.onName} onNote={p.onNote} onOpenChange={(open) => { if (!open) p.onEditClose(); }} onSubmit={p.onSave} onCancel={p.onEditClose} />
      )}
      <ClientDeleteDialog open={p.deleting !== null} name={p.deleting?.name ?? ""} onOpenChange={(open) => { if (!open) p.onDeleteClose(); }} onConfirm={p.onConfirmDelete} />
    </LineTabs>
  );
}

const ERRORS = ["INVALID_NAME", "INVALID_NOTE"];

export function ClientsPanel() {
  const t = useTranslations("clients");
  const router = useRouter();
  const locale = useLocale();
  const tab = resolveClientsTab(useSearchParams().get("tab"));
  const [data, setData] = useState<{ clients: ClientListItem[]; owner_key_last4: string | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<ClientListItem | null>(null);
  const [deleting, setDeleting] = useState<ClientListItem | null>(null);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Bumped by every change to a client, so the report tab — mounted since the page opened — refetches its period. */
  const [version, setVersion] = useState(0);

  const load = useCallback(async () => {
    try { setData(await api("/api/clients")); } catch { setFailed(true); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const errorText = (err: unknown, fallback: string) => {
    const code = err instanceof ApiError ? err.code : undefined;
    return code && ERRORS.includes(code) ? t(`errors.${code}`) : fallback;
  };
  /** One client replaced or removed in place, from the server's answer: the list is never refetched under an open dialog. */
  const replace = (c: ClientListItem) => { setData((d) => d && { ...d, clients: d.clients.map((x) => (x.id === c.id ? c : x)) }); setVersion((v) => v + 1); };
  const drop = (id: string) => { setData((d) => d && { ...d, clients: d.clients.filter((x) => x.id !== id) }); setVersion((v) => v + 1); };

  async function create() {
    setError(null); setBusy(true);
    try {
      const made = await api<ClientMeta>("/api/clients", jsonBody("POST", { name: name.trim(), ...(note.trim() ? { note: note.trim() } : {}) }));
      router.push(`/app/clients/${made.id}`);
    } catch (err) { setError(errorText(err, t("createFailed"))); setBusy(false); }
  }
  async function save() {
    const c = editing!;
    setEditError(null); setBusy(true);
    try {
      replace(await api<ClientListItem>(`/api/clients/${c.id}`, jsonBody("PATCH", { name: name.trim(), note: note.trim() })));
      setEditing(null); toast.success(t("saved"));
    } catch (err) { setEditError(errorText(err, t("saveFailed"))); }
    finally { setBusy(false); }
  }
  async function confirmDelete() {
    const c = deleting!;
    setDeleting(null); setBusy(true);
    try { await api(`/api/clients/${c.id}`, { method: "DELETE" }); drop(c.id); toast.success(t("deleted")); }
    catch { toast.error(t("deleteFailed")); }
    finally { setBusy(false); }
  }
  /** The create and edit dialogs share the name and note fields; each opens from a clean slate. */
  const startCreate = (open: boolean) => { setName(""); setNote(""); setError(null); setBusy(false); setCreateOpen(open); };
  const startEdit = (c: ClientListItem) => { setName(c.name); setNote(c.note ?? ""); setEditError(null); setEditing(c); };

  return (
    <ClientsPanelView
      data={data} failed={failed} report={<ClientsReport locale={locale} version={version} />} tab={tab}
      onTab={(next) => window.history.replaceState(null, "", clientsTabUrl(window.location.pathname, next))}
      createOpen={createOpen} onCreateOpen={startCreate} name={name} note={note} onName={setName} onNote={setNote} error={error} busy={busy} onCreate={() => void create()}
      editing={editing} editError={editError} onEdit={startEdit} onEditClose={() => { if (!busy) setEditing(null); }} onSave={() => void save()}
      deleting={deleting} onDelete={setDeleting} onDeleteClose={() => setDeleting(null)} onConfirmDelete={() => void confirmDelete()}
    />
  );
}
