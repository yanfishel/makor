"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DocTypeChip } from "@/components/DocTypeChip";
import { LocalTime } from "@/components/LocalTime";
import { Pagination } from "@/components/Pagination";
import { StatusBadge } from "@/components/StatusBadge";
import { Tip } from "@/components/Tip";
import { PayerChip, type ReportPayer } from "@/components/clients/PayerChip";
import { api } from "@/lib/client-api";
import { engineChipClass } from "@/lib/chip-tone";
import { formatCost, statusLabel } from "@/lib/format";
import { TokensTriple } from "@/components/reports/ReportTable";
import { PAGE_SIZE } from "@/lib/paging";
import type { ReportDocument } from "@/lib/reports";
import { cn } from "@/lib/utils";

/** A translated label for an enumerated value, the raw value when the vocabulary has grown past the messages. */
function useLabel(ns: "verdicts" | "statuses" | "engines") {
  const t = useTranslations(`labels.${ns}`);
  return (value: string) => (t.has(value) ? t(value) : value);
}

/** Metadata only, and no row opens: a result stays with the account that stored it. The columns are the spec's
 * metadata list (no latency: a report is about volume and money, the documents list has the timings). */
export function ReportDocumentsTable({ items, locale, perspective }: { items: ReportDocument[]; locale: string; perspective: "self" | "other" }) {
  const t = useTranslations("reports");
  const verdict = useLabel("verdicts");
  const status = useLabel("statuses");
  const engine = useLabel("engines");
  if (items.length === 0) return <p className="text-sm text-muted-foreground">{t("documentsEmpty")}</p>;
  return (
    <div className="overflow-x-auto border-t border-foreground">
      <Table>
        <TableHeader><TableRow>{[t("colDate"), t("colType"), t("colVerdict"), t("colStatus"), t("colEngine"), t("colKey"), t("colTokens"), t("colCost")].map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader>
        <TableBody>
          {items.map((r) => {
            const s = statusLabel(r);
            return (
              <TableRow key={r.id}>
                <TableCell className="whitespace-nowrap"><LocalTime iso={r.createdAt} locale={locale} /></TableCell>
                <TableCell><DocTypeChip type={r.docType} /></TableCell>
                <TableCell>{r.verdict ? <StatusBadge value={verdict(r.verdict)} tone={r.verdict} className="font-sans" /> : "—"}</TableCell>
                <TableCell><Tip text={s === "failed" ? r.errorCode ?? String(r.status) : null} mono><StatusBadge value={status(s)} tone={s} className="font-sans" /></Tip></TableCell>
                <TableCell>{r.backend ? <Tip text={r.model} mono><StatusBadge value={engine(r.backend)} tone="neutral" className={cn("font-sans", engineChipClass(r.backend))} /></Tip> : "—"}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <PayerChip payer={(r.keySource ?? "unknown") as ReportPayer} clientLast4={null} ownerLast4={null} perspective={perspective} />
                    {r.keyName && <span className="text-xs text-muted-foreground">{r.keyName}</span>}
                  </div>
                </TableCell>
                <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground"><TokensTriple tokensIn={r.tokensIn} tokensOut={r.tokensOut} tokensCached={r.tokensCached} locale={locale} /></TableCell>
                <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground" dir="ltr" lang="en">{formatCost(r.costUsd)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

interface Loaded { items: ReportDocument[]; total: number; page: number }

/** One scope's documents for the period, paged in place: `url` is the documents route, `client` "own" or a client id. */
export function ReportDocuments({ url, client, query, locale, perspective }: { url: string; client: string; query: string; locale: string; perspective: "self" | "other" }) {
  const t = useTranslations("reports");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const scope = `${url}|${client}|${query}`;
  const [seen, setSeen] = useState(scope);
  if (seen !== scope) { setSeen(scope); setPage(1); setData(null); setFailed(false); }
  useEffect(() => {
    let live = true;
    api<Loaded>(`${url}?${query}&client=${encodeURIComponent(client)}&page=${page}`).then((d) => { if (live) { setData(d); setFailed(false); } }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [url, client, query, page]);
  if (failed) return <Alert variant="destructive"><AlertTitle>{t("documentsFailed")}</AlertTitle></Alert>;
  if (!data) return <div className="space-y-2"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>;
  return (
    <div className="space-y-3">
      <ReportDocumentsTable items={data.items} locale={locale} perspective={perspective} />
      <Pagination page={data.page} total={data.total} pageSize={PAGE_SIZE} onPage={setPage} labels={{ prev: t("prev"), next: t("next"), pageOf: t("pageOf", { page: data.page, pages: Math.max(1, Math.ceil(data.total / PAGE_SIZE)) }) }} />
    </div>
  );
}
