"use client";
import { MoreHorizontal, Pencil, Plus } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ReportPanel } from "@/components/reports/ReportPanel";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import type { Range } from "@/components/DateRangeField";
import { PeriodField } from "@/components/reports/PeriodField";
import { monthRange } from "@/components/reports/period";
import { LineTab, LineTabs, LineTabsContent, LineTabsList } from "@/components/LineTabs";
import { ClientDeleteDialog, ClientEditDialog } from "@/components/clients/ClientHeader";
import { PayerChip, type Payer } from "@/components/clients/PayerChip";
import { CLIENTS_TABS, clientsTabUrl, resolveClientsTab, type ClientsTab } from "@/components/clients/client-tabs";
import { submitClientDialog, type ClientDialog, type ClientEdit } from "@/components/clients/client-detail-state";
import { Link, useRouter } from "@/i18n/routing";
import { toast } from "sonner";
import { ApiError, api } from "@/lib/client-api";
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
 * the lines add up to the total), the total, tokens, cost and the payer split; each row's Documents goes to its page.
 * The same table the admin reads about this owner on /app/reports/:ownerId. The tab names it, so it has no heading.
 */
export function ClientsReport({ locale, version = 0, range, onRange }: { locale: string; version?: number; range?: Range; onRange?: (r: Range) => void }) {
  return <ReportPanel reportUrl="/api/reports" docsUrl="/api/reports/documents" locale={locale} perspective="self" linkClients version={version} range={range} onRange={onRange} />;
}

const NEW_CLIENT = { name: "", note: null, keyLast4: null };
const BLANK: ClientEdit = { name: "", note: "", keyInput: "", removeKey: false };

export interface ClientsPanelViewProps {
  data: { clients: ClientListItem[]; owner_key_last4: string | null } | null; failed: boolean;
  /** The report tab's content (it fetches on its own); kept mounted while the list shows, so its period survives. */
  report: ReactNode;
  /** The report's period field: in the header, opposite the title, in New client's place while the report tab shows. */
  period: ReactNode;
  tab: ClientsTab; onTab: (tab: ClientsTab) => void;
  dialog: ClientDialog | null; edit: ClientEdit; onEdit: (patch: Partial<ClientEdit>) => void; dialogError: string | null; busy: boolean;
  onNew: () => void; onOpenEdit: (c: ClientListItem) => void; onDialogClose: () => void; onSubmit: () => void;
  deleting: ClientListItem | null; onDelete: (c: ClientListItem) => void; onDeleteClose: () => void; onConfirmDelete: () => void;
}

/** The clients page, pure over its props: its head (New client, or the period on the report tab), the list tab — its intro,
 * then each client with its actions — and the report tab. */
export function ClientsPanelView(p: ClientsPanelViewProps) {
  const t = useTranslations("clients");
  const label: Record<ClientsTab, string> = { clients: t("tabClients"), report: t("tabReport") };
  const editing = p.dialog?.mode === "edit" ? p.dialog.client : null;
  return (
    <div className="space-y-6">
      {/* The header carries what the shown tab acts with: New client over the list, the period over the report. */}
      <PageHeader title={t("title")} actions={p.tab === "report" ? p.period : <Button type="button" onClick={p.onNew}><Plus />{t("new")}</Button>} />
      <LineTabs value={p.tab} onValueChange={(v) => p.onTab(v as ClientsTab)} className="gap-6">
        <LineTabsList>{CLIENTS_TABS.map((k) => <LineTab key={k} value={k}>{label[k]}</LineTab>)}</LineTabsList>
        <LineTabsContent value="clients" className="space-y-4">
          <p className="text-sm text-muted-foreground">{t("intro")}</p>
          {p.failed ? <Alert variant="destructive"><AlertTitle>{t("loadFailed")}</AlertTitle></Alert>
            : p.data === null ? <div className="space-y-2"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
            : <ClientsTable clients={p.data.clients} ownerLast4={p.data.owner_key_last4} onEdit={p.onOpenEdit} onDelete={p.onDelete} />}
        </LineTabsContent>
        <LineTabsContent value="report" forceMount className="data-[state=inactive]:hidden">{p.report}</LineTabsContent>
      </LineTabs>

      <ClientEditDialog open={p.dialog !== null} title={t(editing ? "editTitle" : "new")} description={t(editing ? "editText" : "newText")}
        client={editing ?? NEW_CLIENT} edit={p.edit} onEdit={p.onEdit} error={p.dialogError} busy={p.busy} submitLabel={t(editing ? "save" : "create")}
        onOpenChange={(open) => { if (!open) p.onDialogClose(); }} onSubmit={p.onSubmit} onCancel={p.onDialogClose} />
      <ClientDeleteDialog open={p.deleting !== null} name={p.deleting?.name ?? ""} onOpenChange={(open) => { if (!open) p.onDeleteClose(); }} onConfirm={p.onConfirmDelete} />
    </div>
  );
}

const ERRORS = ["INVALID_NAME", "INVALID_NOTE", "ANTHROPIC_KEY_INVALID", "ANTHROPIC_UNREACHABLE"];

export function ClientsPanel() {
  const t = useTranslations("clients");
  const router = useRouter();
  const locale = useLocale();
  const tab = resolveClientsTab(useSearchParams().get("tab"));
  const [data, setData] = useState<{ clients: ClientListItem[]; owner_key_last4: string | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const [dialog, setDialog] = useState<ClientDialog | null>(null);
  const [edit, setEdit] = useState<ClientEdit>(BLANK);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<ClientListItem | null>(null);
  const [busy, setBusy] = useState(false);
  /** Bumped by every change to a client, so the report tab — mounted since the page opened — refetches its period. */
  const [version, setVersion] = useState(0);
  const [range, setRange] = useState<Range>(() => monthRange());

  const load = useCallback(async () => {
    try { setData(await api("/api/clients")); } catch { setFailed(true); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const errorText = (err: unknown, fallback: string) => {
    const code = err instanceof ApiError ? err.code : undefined;
    return code && ERRORS.includes(code) ? t(`errors.${code}`) : fallback;
  };
  /** One client put in place (replaced, or added first) or removed, from the server's answer: the list is never
   * refetched under an open dialog. */
  const put = (c: ClientListItem) => { setData((d) => d && { ...d, clients: d.clients.some((x) => x.id === c.id) ? d.clients.map((x) => (x.id === c.id ? c : x)) : [c, ...d.clients] }); setVersion((v) => v + 1); };
  const drop = (id: string) => { setData((d) => d && { ...d, clients: d.clients.filter((x) => x.id !== id) }); setVersion((v) => v + 1); };

  /** Every open starts from the saved values (none for a new client); closing drops the edits and the error. */
  const open = (next: ClientDialog | null) => {
    const c = next?.mode === "edit" ? next.client : null;
    setEdit(c ? { ...BLANK, name: c.name, note: c.note ?? "" } : BLANK); setDialogError(null); setDialog(next);
  };
  /** One Save, by `submitClientDialog`; what was typed stays in the dialog on any failure (a retry re-sends only what
   * still differs from the client as it now stands), and a success drops it, the typed key with it. */
  async function submit() {
    if (!dialog) return;
    setDialogError(null); setBusy(true);
    const out = await submitClientDialog(api, dialog, edit);
    if (out.kind === "created") { router.push(`/app/clients/${out.id}`); return; }
    if (out.kind === "saved") { if (out.put) put(out.put); open(null); toast.success(t("saved")); }
    if (out.kind === "stay") { if (out.put) put(out.put); setDialog(out.dialog); setDialogError(errorText(out.failure, t(dialog.mode === "edit" ? "saveFailed" : out.dialog.mode === "edit" ? "keyFailed" : "createFailed"))); }
    if (out.kind === "createdKeyFailed") { open(null); void load(); toast.error(errorText(out.failure, t("keyFailed"))); }
    setBusy(false);
  }
  async function confirmDelete() {
    const c = deleting!;
    setDeleting(null); setBusy(true);
    try { await api(`/api/clients/${c.id}`, { method: "DELETE" }); drop(c.id); toast.success(t("deleted")); }
    catch { toast.error(t("deleteFailed")); }
    finally { setBusy(false); }
  }

  return (
    <ClientsPanelView
      data={data} failed={failed} report={<ClientsReport locale={locale} version={version} range={range} onRange={setRange} />} tab={tab}
      period={<PeriodField range={range} onChange={setRange} locale={locale} />}
      onTab={(next) => window.history.replaceState(null, "", clientsTabUrl(window.location.pathname, window.location.search, next))}
      dialog={dialog} edit={edit} onEdit={(patch) => setEdit((e) => ({ ...e, ...patch }))} dialogError={dialogError} busy={busy}
      onNew={() => open({ mode: "create" })} onOpenEdit={(c) => open({ mode: "edit", client: c })} onDialogClose={() => { if (!busy) open(null); }} onSubmit={() => void submit()}
      deleting={deleting} onDelete={setDeleting} onDeleteClose={() => setDeleting(null)} onConfirmDelete={() => void confirmDelete()}
    />
  );
}
