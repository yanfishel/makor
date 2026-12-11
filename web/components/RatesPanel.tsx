"use client";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Coins, RefreshCw } from "lucide-react";
import { LocalTime } from "@/components/LocalTime";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { jsonBody } from "@/lib/client-api";
import { formatMs } from "@/lib/format";
import type { AdminRateSource, AdminRatesBody } from "@/lib/rates-handlers";
import { sourceStateTone } from "@/lib/status-tone";

export const POLL_MS = 3000;

type Patch = { enabled?: boolean; cron?: string; url?: string };

/** An editor remounts — dropping its unsaved edits — only when its own stored settings change, never on another source's save or a status poll. */
export const editorKey = (s: AdminRateSource) => `${s.id}|${s.enabled}|${s.cron}|${s.url}`;

/** The heading, the schedule-off note and "Refresh all" — split out so a test can render it without the fetch. */
export function RatesControls({ schedule, baseUrl, anyRunning, onRefreshAll }: { schedule: boolean; /** undefined while loading: no warning until the server has answered */ baseUrl: string | null | undefined; anyRunning: boolean; onRefreshAll: () => void }) {
  const t = useTranslations("settings.rates");
  return (
    <>
      <div>
        <h2 className="flex items-center gap-2 text-base font-medium"><Coins className="size-4 text-highlight" aria-hidden />{t("section")}</h2>
        <p className="mt-1 text-[13px] text-muted-foreground">{t("intro")}</p>
      </div>
      {baseUrl === null && <p className="text-sm text-warning">{t("noBaseUrl")}</p>}
      {!schedule && <p className="text-sm text-warning">{t("scheduleOff")}</p>}
      <div>
        <Button variant="highlight" onClick={onRefreshAll} disabled={anyRunning}>
          <RefreshCw className={anyRunning ? "animate-spin" : undefined} />{anyRunning ? t("refreshing") : t("refreshAll")}
        </Button>
      </div>
    </>
  );
}

/** One source's settings and last run. Its own form state; Save sends only what changed. */
export function RatesSourceEditor({ source, locale, error, onSave, onRefresh }: {
  source: AdminRateSource; locale: string; error: string | null; onSave: (patch: Patch) => Promise<boolean>; onRefresh: () => void;
}) {
  const t = useTranslations("settings.rates");
  const tr = useTranslations("rates");
  const [enabled, setEnabled] = useState(source.enabled);
  const [cron, setCron] = useState(source.cron);
  const [url, setUrl] = useState(source.url);
  const [busy, setBusy] = useState(false);
  const patch: Patch = {
    ...(enabled !== source.enabled ? { enabled } : {}),
    ...(cron.trim() !== source.cron ? { cron } : {}),
    ...(url.trim() !== source.url ? { url } : {}),
  };
  const dirty = Object.keys(patch).length > 0;
  const state = source.running ? "running" : source.status;
  const id = `rates-${source.id}`;

  const save = async () => {
    setBusy(true);
    try { await onSave(patch); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3 border-t border-foreground/15 pt-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="font-medium">{tr(`sources.${source.id}`)}</span>
        <StatusBadge value={t(`states.${state}`)} tone={sourceStateTone(state)} />
        <span className="text-[13px] text-muted-foreground">
          {t("lastRun")}: {source.fetchedAt ? <LocalTime iso={source.fetchedAt} locale={locale} /> : "—"}
          {source.durationMs !== null && <span className="font-mono"> · {formatMs(source.durationMs)}</span>}
        </span>
      </div>
      {!source.url && <p className="text-xs text-warning">{t("noAddress")}</p>}
      {source.status === "error" && source.error && <p className="text-xs break-words text-destructive">{source.error}</p>}
      <div className="flex items-center gap-2">
        <Switch id={`${id}-enabled`} checked={enabled} disabled={busy} onCheckedChange={setEnabled} />
        <Label htmlFor={`${id}-enabled`} className="font-normal">{t("enabled")}</Label>
      </div>
      <div className="grid gap-3 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
        <div className="space-y-1">
          <Label htmlFor={`${id}-cron`}>{t("cron")}</Label>
          <Input id={`${id}-cron`} className="font-mono" dir="ltr" lang="en" value={cron} disabled={busy} onChange={(e) => setCron(e.target.value)} />
          <p className="text-xs text-muted-foreground">{t("cronHint")}</p>
          {source.runsPerMonth !== null && <p className="text-xs text-muted-foreground">{t("runsPerMonth", { count: source.runsPerMonth })}</p>}
          {source.nextRuns.length > 0 && (
            <p className="text-xs text-muted-foreground">{t("nextRuns")} {source.nextRuns.map((r, i) => <span key={r}>{i > 0 && ", "}<LocalTime iso={r} locale={locale} /></span>)}</p>
          )}
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-url`}>{t("url")}</Label>
          <Input id={`${id}-url`} className="font-mono" dir="ltr" lang="en" value={url} disabled={busy} onChange={(e) => setUrl(e.target.value)} />
        </div>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => void save()} disabled={!dirty || busy}>{t("save")}</Button>
        <Button size="sm" variant="outline" onClick={onRefresh} disabled={source.running}>
          <RefreshCw className={source.running ? "animate-spin" : undefined} />{t("refresh")}
        </Button>
      </div>
    </div>
  );
}

/** The admin's Rates tab: every source's schedule, address and last run. Polls while a source runs. */
export function RatesPanel({ locale }: { locale: string }) {
  const t = useTranslations("settings.rates");
  const [data, setData] = useState<AdminRatesBody | null>(null);
  const [failed, setFailed] = useState(false);
  const [errors, setErrors] = useState<Record<string, string | null>>({});

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/rates");
      if (!res.ok) throw new Error(String(res.status));
      setData((await res.json()) as AdminRatesBody);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  const anyRunning = Boolean(data?.sources.some((s) => s.running));
  useEffect(() => {
    if (!anyRunning) return;
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [anyRunning, load]);

  const refresh = async (source?: string) => {
    try {
      await fetch("/api/admin/rates/refresh", jsonBody("POST", source ? { source } : {}));
    } catch {
      setFailed(true);
    }
    await load();
  };

  const save = async (id: string, patch: Patch): Promise<boolean> => {
    try {
      const res = await fetch(`/api/admin/rates/${id}`, jsonBody("PATCH", patch));
      const body = (await res.json().catch(() => ({}))) as { error?: string; detail?: string };
      if (!res.ok) {
        const message = body.error === "INVALID_CRON" ? t("errors.INVALID_CRON", { detail: body.detail ?? "" }) : body.error === "INVALID_URL" ? t("errors.INVALID_URL") : t("errors.generic");
        setErrors((e) => ({ ...e, [id]: message }));
        return false;
      }
      setErrors((e) => ({ ...e, [id]: null }));
      toast.success(t("saved"));
      await load();
      return true;
    } catch {
      setErrors((e) => ({ ...e, [id]: t("errors.generic") }));
      return false;
    }
  };

  return (
    <section className="space-y-4">
      <RatesControls schedule={data?.schedule ?? true} baseUrl={data?.baseUrl} anyRunning={anyRunning} onRefreshAll={() => void refresh()} />
      {failed && <p className="text-sm text-destructive">{t("loadFailed")}</p>}
      {data?.sources.map((s) => (
        <RatesSourceEditor key={editorKey(s)} source={s} locale={locale} error={errors[s.id] ?? null} onSave={(p) => save(s.id, p)} onRefresh={() => void refresh(s.id)} />
      ))}
    </section>
  );
}
