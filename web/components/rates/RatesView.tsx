"use client";
import { Settings } from "lucide-react";
import { useTranslations } from "next-intl";
import { EmptyState } from "@/components/EmptyState";
import { LineTab, LineTabs, LineTabsContent, LineTabsList } from "@/components/LineTabs";
import { LocalTime } from "@/components/LocalTime";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Link } from "@/i18n/routing";
import { formatFieldDate } from "@/lib/format";
import type { RateRow } from "@/lib/rates/parse";
import { rateState, type ApiRateSource } from "@/lib/rates/view";
import { rateSourceTone } from "@/lib/status-tone";

export interface RatesViewSource extends ApiRateSource { count: number | null; rates: RateRow[] }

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
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px] text-muted-foreground">
        <span>{t(`direction.${source.direction}`, { base: source.base })}</span>
        {source.last_update && <span>{t("lastUpdate")}: <Stamp value={source.last_update} locale={locale} /></span>}
        <span>{t("fetchedAt")}: <LocalTime iso={source.fetched_at} locale={locale} /></span>
        <span>{t("count", { count: source.rates.length })}</span>
        <StatusBadge value={t(`state.${state}`)} tone={rateSourceTone(state)} />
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
                <TableCell className="font-mono" dir="ltr" lang="en">{r.code}</TableCell>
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
