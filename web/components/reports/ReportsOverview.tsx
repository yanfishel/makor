"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import type { Range } from "@/components/DateRangeField";
import { PageHeader } from "@/components/PageHeader";
import { PeriodField } from "@/components/reports/PeriodField";
import { OwnersTable } from "@/components/reports/ReportTable";
import { monthRange, periodQuery } from "@/components/reports/period";
import { api } from "@/lib/client-api";
import type { OwnerSummary, Totals } from "@/lib/reports";

/** The admin's reports page: its header with the period opposite the title, then every owner's totals for it. */
export function ReportsOverview({ locale, title, description }: { locale: string; title: string; description?: string }) {
  const t = useTranslations("reports");
  const [range, setRange] = useState<Range>(() => monthRange());
  const [data, setData] = useState<{ owners: OwnerSummary[]; total: Totals } | null>(null);
  const [failed, setFailed] = useState(false);
  const query = periodQuery(range);
  // A new period clears the old figures at once: old numbers under a new period label are wrong numbers.
  const [seen, setSeen] = useState(query);
  if (seen !== query) { setSeen(query); setData(null); setFailed(false); }
  useEffect(() => {
    let live = true;
    api<{ owners: OwnerSummary[]; total: Totals }>(`/api/admin/reports?${query}`).then((d) => { if (live) setData(d); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [query]);
  return (
    <div className="space-y-6">
      <PageHeader title={title} description={description} actions={<PeriodField range={range} onChange={setRange} locale={locale} />} />
      {failed ? <Alert variant="destructive"><AlertTitle>{t("loadFailed")}</AlertTitle></Alert>
        : !data ? <div className="space-y-2"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
        : <OwnersTable owners={data.owners} total={data.total} locale={locale} />}
    </div>
  );
}
