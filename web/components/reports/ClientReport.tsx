"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import type { Range } from "@/components/DateRangeField";
import { LocalTime } from "@/components/LocalTime";
import { StatTiles, type StatTile } from "@/components/StatTiles";
import { Tip } from "@/components/Tip";
import { PeriodField } from "@/components/reports/PeriodField";
import { ReportDocuments } from "@/components/reports/ReportDocuments";
import { PayerSplit, TokenRun } from "@/components/reports/ReportTable";
import { monthRange, periodQuery } from "@/components/reports/period";
import { api } from "@/lib/client-api";
import { formatCost } from "@/lib/format";
import type { ReportRow } from "@/lib/reports";

type T = (key: string, values?: Record<string, number>) => string;

/**
 * One client's figures as the dashboard's ledger row. A client with no line in the period (none is expected for a
 * live client, but a report is not the place to crash) reads as zeros and dashes. Every figure is an English LTR run;
 * the tokens are one run per number, in the page's direction, as in the report table.
 */
export function clientTiles(row: ReportRow | undefined, locale: string, t: T): StatTile[] {
  const x = row?.totals;
  const failedOrPending = (x?.failed ?? 0) + (x?.pending ?? 0);
  return [
    { label: t("colDocs"), value: String(x?.docs ?? 0), hint: x && failedOrPending > 0 ? t("docsDetail", { ok: x.ok, failed: x.failed, pending: x.pending }) : undefined },
    { label: t("tileTokens"), value: <TokenRun parts={[x?.tokensIn ?? 0, x?.tokensOut ?? 0]} locale={locale} />, hint: x?.tokensCached ? t("tileCached", { n: x.tokensCached }) : undefined },
    {
      label: t("colCost"), value: <bdi lang="en">{formatCost(x?.costUsd ?? null)}</bdi>,
      hint: x?.unpriced ? <Tip text={t("unpricedHint")} dir="auto"><span>{t("unpriced", { n: x.unpriced })}</span></Tip> : undefined,
    },
    { label: t("colLast"), value: row?.lastDocumentAt ? <LocalTime iso={row.lastDocumentAt} locale={locale} /> : "—", text: true },
  ];
}

/** A client's own page: the period, its tiles, who paid, and its documents — from the owner's report, as `ReportPanel` reads it. */
export function ClientReport({ clientId, locale }: { clientId: string; locale: string }) {
  const t = useTranslations("reports");
  const [range, setRange] = useState<Range>(() => monthRange());
  const [data, setData] = useState<{ clients: ReportRow[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const query = periodQuery(range);
  // A new period clears the old figures at once: old numbers under a new period label are wrong numbers.
  const [seen, setSeen] = useState(query);
  if (seen !== query) { setSeen(query); setData(null); setFailed(false); }
  useEffect(() => {
    let live = true;
    api<{ clients: ReportRow[] }>(`/api/reports?${query}`).then((d) => { if (live) setData(d); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [query]);
  const row = data?.clients.find((c) => c.clientId === clientId);
  return (
    <div className="space-y-4">
      <PeriodField range={range} onChange={setRange} locale={locale} />
      {failed ? <Alert variant="destructive"><AlertTitle>{t("loadFailed")}</AlertTitle></Alert>
        : !data ? <Skeleton className="h-20 w-full" />
        : (
          <>
            <StatTiles tiles={clientTiles(row, locale, t as T)} />
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">{t("colPayers")}</span>
              {row ? <PayerSplit totals={row.totals} perspective="self" /> : <span className="text-muted-foreground">—</span>}
            </div>
          </>
        )}
      <div className="space-y-2">
        <h3 className="text-sm font-medium">{t("documentsTitle")}</h3>
        <ReportDocuments url="/api/reports/documents" client={clientId} query={query} locale={locale} perspective="self" />
      </div>
    </div>
  );
}
