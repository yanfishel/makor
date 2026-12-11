"use client";
import { type ReactNode, useEffect, useReducer, useState } from "react";
import { useTranslations } from "next-intl";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import type { Range } from "@/components/DateRangeField";
import { PageHeader } from "@/components/PageHeader";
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

export interface ReportFetch { data: Report | null; failed: boolean }
export type ReportFetchEvent = { type: "period" } | { type: "loaded"; data: Report } | { type: "failed" };

/** A report's fetch state: a new period starts clean (old figures under a new period are wrong figures); a load shows
 * and clears an earlier failure; a failure shows only when there is nothing to show — a refetch of the same period
 * that fails keeps the figures it has. */
export function reportFetch(state: ReportFetch, event: ReportFetchEvent): ReportFetch {
  if (event.type === "period") return { data: null, failed: false };
  if (event.type === "loaded") return { data: event.data, failed: false };
  return state.data ? state : { data: null, failed: true };
}

/** The scope a closing sheet shows: its last one, so the content stays put while the sheet slides out. */
export const stickyScope = (current: string | null, last: string | null): string | null => current ?? last;

/** Where an owner's Documents goes: own documents to the documents page, a live client to its page's documents tab,
 * each with the period (`query`, from=&to=); a deleted client has no page. */
export function ownerDocumentsHref(row: ReportRow, query: string): string | null {
  if (row.clientId === null) return `/app/documents?${query}`;
  return row.deleted ? null : `/app/clients/${row.clientId}?tab=documents&${query}`;
}

/**
 * One owner's report with its period: the whole table (own, every client, the total). The owner's own report
 * (`linkClients`) links each row's Documents to its page (`ownerDocumentsHref`); anything without a page — the admin
 * reading another owner, a deleted client — opens the row's documents, paged, in a side sheet over the report.
 * `reportUrl` / `docsUrl` are the owner's routes or the admin's read-only ones. A client's own page uses `ClientReport`.
 * A new `version` refetches the same period in place (the owner changed a client elsewhere on the page): the old
 * figures stay until the new ones arrive, since the period has not changed.
 */
export function ReportPanel({ reportUrl, docsUrl, locale, perspective, linkClients = false, version = 0, header, range: heldRange, onRange }: {
  reportUrl: string; docsUrl: string; locale: string; perspective: Perspective; linkClients?: boolean; version?: number;
  /** When the report heads its page: the page header, with the period opposite the title. */
  header?: { title: string; description?: ReactNode };
  /** The period, when the page holds it (and shows its field in its own header); else the report holds its own. */
  range?: Range; onRange?: (r: Range) => void;
}) {
  const t = useTranslations("reports");
  const [ownRange, setOwnRange] = useState<Range>(() => monthRange());
  const range = heldRange ?? ownRange;
  const setRange = onRange ?? setOwnRange;
  const period = <PeriodField range={range} onChange={setRange} locale={locale} />;
  const [{ data, failed }, dispatch] = useReducer(reportFetch, { data: null, failed: false });
  const [selected, setSelected] = useState<string | null>(null);
  const query = periodQuery(range);
  // A new period clears the old figures at once: old numbers under a new period label are wrong numbers.
  const scope = `${reportUrl}?${query}`;
  const [seen, setSeen] = useState(scope);
  if (seen !== scope) { setSeen(scope); dispatch({ type: "period" }); }
  useEffect(() => {
    let live = true;
    api<Report>(`${reportUrl}?${query}`).then((d) => { if (live) dispatch({ type: "loaded", data: d }); }).catch(() => { if (live) dispatch({ type: "failed" }); });
    return () => { live = false; };
  }, [reportUrl, query, version]);
  const rows = data && [data.own, ...data.clients];
  const shown = shownScope(rows, selected);
  // The sheet keeps showing its last scope while it closes, so its title and list do not blank mid-slide.
  const [lastShown, setLastShown] = useState<string | null>(null);
  if (shown !== null && shown !== lastShown) setLastShown(shown);
  const inSheet = stickyScope(shown, lastShown);
  const shownRow = rows?.find((r) => (r.clientId ?? OWN_KEY) === inSheet);
  return (
    <div className={header ? "space-y-6" : "space-y-4"}>
      {header ? <PageHeader title={header.title} description={header.description} actions={period} /> : !heldRange && period}
      {failed ? <Alert variant="destructive"><AlertTitle>{t("loadFailed")}</AlertTitle></Alert>
        : !data || !rows ? <div className="space-y-2"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
        : <ReportTable rows={rows} total={data.total} locale={locale} perspective={perspective} linkClients={linkClients} selected={shown}
            onSelect={setSelected} documentsHref={linkClients ? (r) => ownerDocumentsHref(r, query) : undefined} />}
      <Sheet open={shown !== null} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        <SheetContent side={locale === "he" ? "left" : "right"} className="w-full gap-0 overflow-y-auto data-[side=left]:sm:max-w-4xl data-[side=right]:sm:max-w-4xl">
          {/* The close button sits at the end corner: the header keeps clear of it, and a Latin name on a Hebrew page
              is sized to its text so it starts where the page reads from, not under the button. */}
          <SheetHeader className="pe-12">
            <SheetTitle dir="auto" className="w-fit max-w-full">{shownRow ? shownRow.clientId === null ? t("own") : shownRow.name : t("documentsTitle")}</SheetTitle>
            <SheetDescription>{t("documentsTitle")} · <bdi dir="ltr" lang="en">{range.from ?? "…"} – {range.to ?? "…"}</bdi></SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-4">
            {inSheet && <ReportDocuments url={docsUrl} client={inSheet} query={query} locale={locale} perspective={perspective} />}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
