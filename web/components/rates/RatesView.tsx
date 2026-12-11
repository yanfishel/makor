"use client";
import { Braces, ChevronDown, Download, Settings } from "lucide-react";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { CodeBlock } from "@/components/CodeBlock";
import { EmptyState } from "@/components/EmptyState";
import { LineTab, LineTabs, LineTabsContent, LineTabsList } from "@/components/LineTabs";
import { LocalTime } from "@/components/LocalTime";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Link } from "@/i18n/routing";
import { formatFieldDate } from "@/lib/format";
import { flagClass } from "@/lib/rates/flags";
import type { RateRow } from "@/lib/rates/parse";
import { RATE_SOURCES } from "@/lib/rates/sources";
import { rateState, type ApiRateSource } from "@/lib/rates/view";
import { rateSourceTone } from "@/lib/status-tone";

export interface RatesViewSource extends ApiRateSource { count: number | null; rates: RateRow[] }

/** The API address a download button points at: the session authenticates it like a key. */
export const downloadHref = (source: string, format: "json" | "xml") => `/api/v1/rates/${source}?format=${format}&download=1`;

/** What GET /api/v1/rates/{source} answers, pretty-printed: the page's JSON view. */
export function sourceJson(s: RatesViewSource): string {
  const { count: _count, ...body } = s;
  void _count;
  return JSON.stringify(body, null, 2);
}

/** The country's flag; without one, an empty box of the same width so the codes stay aligned. Nothing in a table without flags. */
function Flag({ code, show }: { code: string; show: boolean }) {
  if (!show) return null;
  const cls = flagClass(code);
  if (cls) return <span className={`${cls} shrink-0 rounded-[2px] ring-1 ring-foreground/10`} aria-hidden="true"></span>;
  return <span data-flag="none" className="inline-block h-[1em] w-[1.333em] shrink-0" aria-hidden="true"></span>;
}

/** View as JSON; Download as JSON or as XML in the source's own file format. */
function SourceActions({ source }: { source: RatesViewSource }) {
  const t = useTranslations("rates");
  const ta = useTranslations("app");
  const [open, setOpen] = useState(false);
  return (
    <div className="flex shrink-0 gap-2">
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Braces />JSON</Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button size="sm" variant="outline"><Download />{t("download")}<ChevronDown /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {(["json", "xml"] as const).map((f) => (
            <DropdownMenuItem key={f} asChild><a href={downloadHref(source.source, f)} download>{f.toUpperCase()}</a></DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle>{t(`sources.${source.source}`)} · JSON</DialogTitle></DialogHeader>
          <CodeBlock code={sourceJson(source)} labels={{ copy: ta("copy"), copied: ta("copied") }} className="max-h-[60vh]" />
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** A rate date (boi) as the app prints dates; a moment in the reader's local time. */
function Stamp({ value, locale }: { value: string; locale: string }) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? <span className="font-mono">{formatFieldDate(value) ?? value}</span> : <LocalTime iso={value} locale={locale} />;
}

/** One source: what its numbers mean, how fresh they are, and its rows in file order, as published. */
export function RatesSourcePanel({ source, locale, isAdmin }: { source: RatesViewSource; locale: string; isAdmin: boolean }) {
  const t = useTranslations("rates");
  const state = rateState(source);
  if (!source.fetched_at) {
    return (
      <div className="space-y-3">
        <EmptyState silhouette="other" title={t("neverLoaded")} text={t("neverLoadedHint")}
          action={isAdmin ? <Button asChild variant="outline"><Link href={{ pathname: "/app/settings", query: { tab: "rates" } }}><Settings />{t("openSettings")}</Link></Button> : undefined} />
        {/* A source that tried and failed says why, rather than looking merely not yet loaded. */}
        {source.error && <p className="text-sm break-words text-destructive">{t("lastError", { error: source.error })}</p>}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 text-[13px] text-muted-foreground">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{t(`direction.${source.direction}`, { base: source.base })}</span>
            <StatusBadge value={t(`state.${state}`)} tone={rateSourceTone(state)} />
          </p>
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            {source.last_update && <span>{t("lastUpdate")}: <Stamp value={source.last_update} locale={locale} /></span>}
            <span>{t("fetchedAt")}: <LocalTime iso={source.fetched_at} locale={locale} /></span>
            <span>{t("count", { count: source.rates.length })}</span>
          </p>
        </div>
        <SourceActions source={source} />
      </div>
      {source.error && <p className="text-sm break-words text-destructive">{t("lastError", { error: source.error })}</p>}
      <div className="overflow-x-auto border-t border-foreground">
        <Table>
          <TableHeader>
            <TableRow>{(["code", "name", "unit", "rate"] as const).map((c) => <TableHead key={c}>{t(`cols.${c}`)}</TableHead>)}</TableRow>
          </TableHeader>
          <TableBody>
            {source.rates.map((r, i) => (
              <TableRow key={`${i}-${r.code}`}>
                <TableCell>
                  {/* dir only on the code itself, so the flag mirrors with the page in Hebrew */}
                  <span className="inline-flex items-center gap-2"><Flag code={r.code} show={RATE_SOURCES[source.source].flags} /><bdi dir="ltr" lang="en" className="font-mono">{r.code}</bdi></span>
                </TableCell>
                <TableCell>{r.name ?? "—"}</TableCell>
                <TableCell className="font-mono" dir="ltr" lang="en">{r.unit}</TableCell>
                <TableCell className="font-mono" dir="ltr" lang="en">{String(r.rate)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

/** Every source in a tab of its own, the first one open; the providers credited under the tabs. */
export function RatesView({ sources, locale, isAdmin }: { sources: RatesViewSource[]; locale: string; isAdmin: boolean }) {
  const t = useTranslations("rates");
  return (
    <div className="space-y-6">
      <LineTabs defaultValue={sources[0]?.source} className="gap-6">
        <LineTabsList>{sources.map((s) => <LineTab key={s.source} value={s.source}>{t(`sources.${s.source}`)}</LineTab>)}</LineTabsList>
        {sources.map((s) => (
          <LineTabsContent key={s.source} value={s.source}><RatesSourcePanel source={s} locale={locale} isAdmin={isAdmin} /></LineTabsContent>
        ))}
      </LineTabs>
      <p className="text-xs text-muted-foreground">{t("attribution")}</p>
    </div>
  );
}
