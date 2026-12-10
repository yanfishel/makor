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

/**
 * One owner's report with its period. Without `only` it is the whole table (own, every client, the total) and a
 * row's Documents button opens that scope's list below; with `only` (a client's own page) it is that client's
 * line and its documents. `reportUrl` / `docsUrl` are the owner's routes or the admin's read-only ones.
 */
export function ReportPanel({ reportUrl, docsUrl, locale, perspective, linkClients = false, only }: {
  reportUrl: string; docsUrl: string; locale: string; perspective: Perspective; linkClients?: boolean; only?: string;
}) {
  const t = useTranslations("reports");
  const [range, setRange] = useState<Range>(() => monthRange());
  const [data, setData] = useState<Report | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const query = periodQuery(range);
  useEffect(() => {
    let live = true;
    setFailed(false);
    api<Report>(`${reportUrl}?${query}`).then((d) => { if (live) setData(d); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [reportUrl, query]);
  const rows = data && (only ? data.clients.filter((c) => c.clientId === only) : [data.own, ...data.clients]);
  const shown = only ?? selected;
  return (
    <div className="space-y-4">
      <PeriodField range={range} onChange={setRange} locale={locale} />
      {failed ? <Alert variant="destructive"><AlertTitle>{t("loadFailed")}</AlertTitle></Alert>
        : !data || !rows ? <div className="space-y-2"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
        : <ReportTable rows={rows} total={only ? undefined : data.total} locale={locale} perspective={perspective} linkClients={linkClients} selected={shown} onSelect={only ? undefined : (k) => setSelected(selected === k ? null : k)} />}
      {shown && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium">{t("documentsTitle")}</h3>
          <ReportDocuments url={docsUrl} client={shown === OWN_KEY ? OWN_KEY : shown} query={query} locale={locale} perspective={perspective} />
        </div>
      )}
    </div>
  );
}
