"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import type { Range } from "@/components/DateRangeField";
import { PeriodField } from "@/components/reports/PeriodField";
import { ReportDocuments } from "@/components/reports/ReportDocuments";
import { OWN_KEY, ReportTable, type Perspective } from "@/components/reports/ReportTable";
import { monthRange, periodQuery } from "@/components/reports/period";
import { api } from "@/lib/client-api";
import type { ReportRow, Totals } from "@/lib/reports";

interface Report { own: ReportRow; clients: ReportRow[]; total: Totals }

/** Whose documents are listed under the table: the selected line while it is still in the report — a deleted client
 * drops out of a period without its documents, and so does its list. */
export function shownScope(rows: ReportRow[] | null, selected: string | null): string | null {
  return selected !== null && rows?.some((r) => (r.clientId ?? OWN_KEY) === selected) ? selected : null;
}

/**
 * One owner's report with its period: the whole table (own, every client, the total), and a row's Documents button
 * opens that scope's list below. `reportUrl` / `docsUrl` are the owner's routes or the admin's read-only ones. A
 * client's own page uses `ClientReport` instead. A new `version` refetches the same period in place (the owner changed a
 * client elsewhere on the page): the old figures stay until the new ones arrive, since the period has not changed.
 */
export function ReportPanel({ reportUrl, docsUrl, locale, perspective, linkClients = false, version = 0 }: {
  reportUrl: string; docsUrl: string; locale: string; perspective: Perspective; linkClients?: boolean; version?: number;
}) {
  const t = useTranslations("reports");
  const [range, setRange] = useState<Range>(() => monthRange());
  const [data, setData] = useState<Report | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const query = periodQuery(range);
  // A new period clears the old figures at once: old numbers under a new period label are wrong numbers.
  const scope = `${reportUrl}?${query}`;
  const [seen, setSeen] = useState(scope);
  if (seen !== scope) { setSeen(scope); setData(null); setFailed(false); }
  useEffect(() => {
    let live = true;
    api<Report>(`${reportUrl}?${query}`).then((d) => { if (live) setData(d); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [reportUrl, query, version]);
  const rows = data && [data.own, ...data.clients];
  const shown = shownScope(rows, selected);
  return (
    <div className="space-y-4">
      <PeriodField range={range} onChange={setRange} locale={locale} />
      {failed ? <Alert variant="destructive"><AlertTitle>{t("loadFailed")}</AlertTitle></Alert>
        : !data || !rows ? <div className="space-y-2"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
        : <ReportTable rows={rows} total={data.total} locale={locale} perspective={perspective} linkClients={linkClients} selected={shown} onSelect={(k) => setSelected(shown === k ? null : k)} />}
      {shown && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium">{t("documentsTitle")}</h3>
          <ReportDocuments url={docsUrl} client={shown === OWN_KEY ? OWN_KEY : shown} query={query} locale={locale} perspective={perspective} />
        </div>
      )}
    </div>
  );
}
