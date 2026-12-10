"use client";
import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { CostCell, DocsCell } from "@/components/reports/ReportTable";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Range } from "@/components/DateRangeField";
import { PeriodField } from "@/components/reports/PeriodField";
import { monthRange, periodQuery } from "@/components/reports/period";
import { EmptyState } from "@/components/EmptyState";
import { PayerChip, type Payer } from "@/components/clients/PayerChip";
import { Link, useRouter } from "@/i18n/routing";
import { ApiError, api, jsonBody } from "@/lib/client-api";
import type { ClientMeta } from "@/lib/clients";
import type { ReportRow, Totals } from "@/lib/reports";

/** A client as `GET /api/clients` lists it. */
export type ClientListItem = ClientMeta & { payer: Payer; activeKeys: number };

/** `GET /api/reports`: the owner's own line, one per client, and the total. */
export interface OwnerReport { own: ReportRow; clients: ReportRow[]; total: Totals }

/** The list itself, pure: the panel around it owns the fetch. With a `report` it adds the period's documents and cost per client, and the own and total lines. */
export function ClientsTable({ clients, ownerLast4, report }: { clients: ClientListItem[]; ownerLast4: string | null; report?: OwnerReport | null }) {
  const t = useTranslations("clients");
  const tr = useTranslations("reports");
  const figures = new Map((report?.clients ?? []).map((r) => [r.clientId, r.totals]));
  if (clients.length === 0) return <EmptyState title={t("empty")} text={t("emptyText")} silhouette="other" />;
  return (
    <div className="overflow-x-auto border-t border-foreground">
      <Table>
        <TableHeader><TableRow>{[t("colName"), t("colPayer"), t("colKeys"), t("colCreated"), ...(report ? [tr("colDocs"), tr("colCost")] : [])].map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader>
        <TableBody>
          {clients.map((c) => (
            <TableRow key={c.id}>
              <TableCell><Link href={`/app/clients/${c.id}`} className="font-medium underline-offset-4 hover:underline">{c.name}</Link>{c.note && <div className="max-w-xs truncate text-xs text-muted-foreground">{c.note}</div>}</TableCell>
              <TableCell><PayerChip payer={c.payer} clientLast4={c.keyLast4} ownerLast4={ownerLast4} /></TableCell>
              <TableCell className="tabular-nums">{c.activeKeys}</TableCell>
              <TableCell><span dir="ltr">{c.createdAt.slice(0, 10)}</span></TableCell>
              {report && figures.has(c.id) && <><DocsCell totals={figures.get(c.id)!} /><CostCell totals={figures.get(c.id)!} /></>}
            </TableRow>
          ))}
          {report && [[tr("own"), report.own.totals], [tr("total"), report.total]].map(([label, totals], i) => (
            <TableRow key={i} className={i === 1 ? "border-t border-foreground font-medium" : undefined}>
              <TableCell>{label as string}</TableCell><TableCell /><TableCell /><TableCell />
              <DocsCell totals={totals as Totals} /><CostCell totals={totals as Totals} />
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

const ERRORS = ["INVALID_NAME", "INVALID_NOTE"];

export function ClientsPanel() {
  const t = useTranslations("clients");
  const ta = useTranslations("app");
  const router = useRouter();
  const locale = useLocale();
  const [data, setData] = useState<{ clients: ClientListItem[]; owner_key_last4: string | null } | null>(null);
  const [range, setRange] = useState<Range>(() => monthRange());
  const [report, setReport] = useState<OwnerReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setData(await api("/api/clients")); } catch { setFailed(true); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  // The report is an addition: when it fails the list still shows, without its figures.
  const query = periodQuery(range);
  useEffect(() => {
    let live = true;
    api<OwnerReport>(`/api/reports?${query}`).then((r) => { if (live) setReport(r); }).catch(() => { if (live) setReport(null); });
    return () => { live = false; };
  }, [query]);

  async function create() {
    setError(null); setBusy(true);
    try {
      const made = await api<ClientMeta>("/api/clients", jsonBody("POST", { name: name.trim(), ...(note.trim() ? { note: note.trim() } : {}) }));
      router.push(`/app/clients/${made.id}`);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : undefined;
      setError(code && ERRORS.includes(code) ? t(`errors.${code}`) : t("createFailed"));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodField range={range} onChange={setRange} locale={locale} />
        <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setError(null); setBusy(false); } }}>
          <DialogTrigger asChild><Button><Plus />{t("new")}</Button></DialogTrigger>
          <DialogContent>
            <form onSubmit={(e) => { e.preventDefault(); void create(); }} className="space-y-4">
              <DialogHeader><DialogTitle>{t("new")}</DialogTitle><DialogDescription>{t("newText")}</DialogDescription></DialogHeader>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("namePlaceholder")} aria-label={t("namePlaceholder")} maxLength={64} autoFocus />
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("notePlaceholder")} aria-label={t("notePlaceholder")} maxLength={500} />
              {error && <Alert variant="destructive"><AlertTitle>{error}</AlertTitle></Alert>}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>{ta("cancel")}</Button>
                <Button type="submit" disabled={!name.trim() || busy}>{t("create")}</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>
      {failed ? <Alert variant="destructive"><AlertTitle>{t("loadFailed")}</AlertTitle></Alert>
        : data === null ? <div className="space-y-2"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
        : <ClientsTable clients={data.clients} ownerLast4={data.owner_key_last4} report={report} />}
    </div>
  );
}
