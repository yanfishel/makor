"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Coins, Pencil, RefreshCw } from "lucide-react";
import { LocalTime } from "@/components/LocalTime";
import { NativeSelect } from "@/components/NativeSelect";
import { StatusBadge } from "@/components/StatusBadge";
import { Tip } from "@/components/Tip";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { jsonBody } from "@/lib/client-api";
import { formatMs } from "@/lib/format";
import { nextRunAfter, runsPerMonth, validateCron } from "@/lib/rates/cron";
import { HOUR_STEPS, MINUTE_STEPS, parseSchedule, scheduleMask, type Schedule, type ScheduleKind } from "@/lib/rates/presets";
import type { AdminRateSource, AdminRatesBody } from "@/lib/rates-handlers";
import { sourceStateTone } from "@/lib/status-tone";

export const POLL_MS = 3000;

type Patch = { enabled?: boolean; cron?: string; url?: string | null };
type T = (key: string, values?: Record<string, string | number>) => string;

const pad = (n: number) => String(n).padStart(2, "0");

/** A mask in words when it is a preset (`t` scoped to settings.rates), null for a custom one — which is then shown as itself. */
export function describeSchedule(t: T, mask: string): string | null {
  const s = parseSchedule(mask);
  switch (s.kind) {
    case "minutes": return s.from === 0 ? t("desc.minutes", { every: s.every }) : t("desc.minutesFrom", { every: s.every, from: pad(s.from) });
    case "hourly": return t("desc.hourly", { minute: pad(s.minute) });
    case "hours": return t("desc.hours", { every: s.every, minute: pad(s.minute) });
    case "daily": return t("desc.daily", { time: `${pad(s.hour)}:${pad(s.minute)}` });
    case "custom": return null;
  }
}

/** What Save sends: only what changed; an address field back at the default, or emptied, drops the saved address. */
export function formPatch(source: AdminRateSource, form: { enabled: boolean; mask: string; url: string }): Patch {
  const patch: Patch = {};
  if (form.enabled !== source.enabled) patch.enabled = form.enabled;
  const mask = form.mask.trim().split(/\s+/).join(" ");
  if (mask !== source.cron) patch.cron = mask;
  const url = form.url.trim();
  const saved = source.url !== source.defaultUrl;
  if (url === "" || url === source.defaultUrl) { if (saved) patch.url = null; }
  else if (url !== source.url) patch.url = url;
  return patch;
}

/** The heading, the configuration warnings and "Refresh all" — split out so a test can render it without the fetch. */
export function RatesControls({ schedule, baseUrl, anyRunning, onRefreshAll }: { schedule: boolean; /** undefined while loading: no warning until the server has answered */ baseUrl: string | null | undefined; anyRunning: boolean; onRefreshAll: () => void }) {
  const t = useTranslations("settings.rates");
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-medium"><Coins className="size-4 text-highlight" aria-hidden />{t("section")}</h2>
          <p className="mt-1 text-[13px] text-muted-foreground">{t("intro")}</p>
        </div>
        <Button variant="highlight" onClick={onRefreshAll} disabled={anyRunning}>
          <RefreshCw className={anyRunning ? "animate-spin" : undefined} />{anyRunning ? t("refreshing") : t("refreshAll")}
        </Button>
      </div>
      {baseUrl === null && <p className="text-sm text-warning">{t("noBaseUrl")}</p>}
      {!schedule && <p className="text-sm text-warning">{t("scheduleOff")}</p>}
    </>
  );
}

/** One row per source: status, the schedule in words with its next run, the last fetch, refresh and edit. Problems sit in the row they belong to. */
export function RatesTable({ sources, locale, onRefresh, onEdit }: { sources: AdminRateSource[]; locale: string; onRefresh: (id: string) => void; onEdit: (id: string) => void }) {
  const t = useTranslations("settings.rates");
  const tr = useTranslations("rates");
  return (
    <div className="overflow-x-auto border-t border-foreground">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("cols.source")}</TableHead>
            <TableHead>{t("cols.schedule")}</TableHead>
            <TableHead>{t("cols.lastFetch")}</TableHead>
            <TableHead><span className="sr-only">{t("cols.actions")}</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sources.map((s) => {
            const state = s.running ? "running" : s.status;
            const words = describeSchedule(t, s.cron);
            return (
              <TableRow key={s.id} className="align-top">
                <TableCell className="space-y-1">
                  <div className="flex items-center gap-2 font-medium">{tr(`sources.${s.id}`)}<StatusBadge value={t(`states.${state}`)} tone={sourceStateTone(state)} /></div>
                  {!s.url && <p className="text-xs text-warning">{t("noAddress")}</p>}
                  {s.status === "error" && s.error && <p className="max-w-sm text-xs break-words text-destructive">{s.error}</p>}
                </TableCell>
                <TableCell className="space-y-1">
                  {!s.enabled ? <span className="text-muted-foreground">{t("off")}</span>
                    : words ? <span>{words}</span>
                    : <code className="font-mono text-[13px]" dir="ltr" lang="en">{s.cron}</code>}
                  {s.enabled && s.nextRuns[0] && <p className="text-xs text-muted-foreground">{t("next", { time: "" })}<LocalTime iso={s.nextRuns[0]} locale={locale} /></p>}
                </TableCell>
                <TableCell className="text-[13px]">
                  {s.fetchedAt ? (
                    <span className="space-x-1">
                      <LocalTime iso={s.fetchedAt} locale={locale} />
                      {s.rowCount !== null && <span className="text-muted-foreground">· {t("rowsCount", { count: s.rowCount })}</span>}
                      {s.durationMs !== null && <span className="font-mono text-muted-foreground">· {formatMs(s.durationMs)}</span>}
                    </span>
                  ) : "—"}
                </TableCell>
                <TableCell className="text-end whitespace-nowrap">
                  <Tip text={t("refresh")}>
                    <Button size="icon-sm" variant="ghost" aria-label={`${t("refresh")} ${tr(`sources.${s.id}`)}`} onClick={() => onRefresh(s.id)} disabled={s.running}>
                      <RefreshCw className={s.running ? "animate-spin" : undefined} />
                    </Button>
                  </Tip>
                  <Button size="sm" variant="outline" onClick={() => onEdit(s.id)}><Pencil />{t("edit")}</Button>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

const DEFAULTS: Record<Exclude<ScheduleKind, "custom">, Schedule> = {
  minutes: { kind: "minutes", every: 15, from: 0 },
  hourly: { kind: "hourly", minute: 0 },
  hours: { kind: "hours", every: 2, minute: 0 },
  daily: { kind: "daily", hour: 3, minute: 0 },
};

/** A 0..max integer field; anything else leaves the value as it was. */
function NumberField({ id, label, value, max, onChange }: { id: string; label: string; value: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type="number" inputMode="numeric" min={0} max={max} value={value} className="w-24 font-mono" dir="ltr" lang="en"
        onChange={(e) => { const n = Number(e.target.value); if (Number.isInteger(n) && n >= 0 && n <= max) onChange(n); }} />
    </div>
  );
}

/** The fields of one schedule kind. Changing the kind starts from that kind's default; a custom mask starts from the current one. */
function ScheduleFields({ schedule, onChange, idPrefix }: { schedule: Schedule; onChange: (s: Schedule) => void; idPrefix: string }) {
  const t = useTranslations("settings.rates.dialog");
  switch (schedule.kind) {
    case "minutes":
      return (
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-every`}>{t("every")}</Label>
            <NativeSelect id={`${idPrefix}-every`} wrapperClassName="w-28" value={schedule.every} onChange={(e) => { const every = Number(e.target.value); onChange({ ...schedule, every, from: Math.min(schedule.from, every - 1) }); }}>
              {MINUTE_STEPS.map((n) => <option key={n} value={n}>{n} {t("minutesUnit")}</option>)}
            </NativeSelect>
          </div>
          <NumberField id={`${idPrefix}-from`} label={t("from")} value={schedule.from} max={schedule.every - 1} onChange={(from) => onChange({ ...schedule, from })} />
        </div>
      );
    case "hourly":
      return <NumberField id={`${idPrefix}-minute`} label={t("atMinute")} value={schedule.minute} max={59} onChange={(minute) => onChange({ ...schedule, minute })} />;
    case "hours":
      return (
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-every`}>{t("every")}</Label>
            <NativeSelect id={`${idPrefix}-every`} wrapperClassName="w-28" value={schedule.every} onChange={(e) => onChange({ ...schedule, every: Number(e.target.value) })}>
              {HOUR_STEPS.map((n) => <option key={n} value={n}>{n} {t("hoursUnit")}</option>)}
            </NativeSelect>
          </div>
          <NumberField id={`${idPrefix}-minute`} label={t("atMinute")} value={schedule.minute} max={59} onChange={(minute) => onChange({ ...schedule, minute })} />
        </div>
      );
    case "daily":
      return (
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-time`}>{t("at")}</Label>
          <Input id={`${idPrefix}-time`} type="time" step={60} className="w-32 font-mono" dir="ltr" lang="en" value={`${pad(schedule.hour)}:${pad(schedule.minute)}`}
            onChange={(e) => { const m = /^(\d{2}):(\d{2})/.exec(e.target.value); if (m) onChange({ ...schedule, hour: Number(m[1]), minute: Number(m[2]) }); }} />
        </div>
      );
    case "custom":
      return (
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-mask`}>{t("mask")}</Label>
          <Input id={`${idPrefix}-mask`} className="font-mono" dir="ltr" lang="en" value={schedule.mask} onChange={(e) => onChange({ kind: "custom", mask: e.target.value })} />
          <p className="text-xs text-muted-foreground">{t("maskHint")}</p>
        </div>
      );
  }
}

/** The edit dialog's body: the switch, the schedule as a preset (or a custom mask) with a live one-line preview, and the address folded away. */
export function RateSourceForm({ source, locale, error, busy, onSave, onCancel }: {
  source: AdminRateSource; locale: string; error: string | null; busy: boolean; onSave: (patch: Patch) => void; onCancel: () => void;
}) {
  const t = useTranslations("settings.rates");
  const td = useTranslations("settings.rates.dialog");
  const ta = useTranslations("app");
  const [enabled, setEnabled] = useState(source.enabled);
  const [schedule, setSchedule] = useState<Schedule>(() => parseSchedule(source.cron));
  const [url, setUrl] = useState(source.url);
  const id = `rate-${source.id}`;
  const mask = scheduleMask(schedule);
  const invalid = validateCron(mask);
  // The browser computes the preview from the same code the server runs; the server still validates on save.
  const preview = useMemo(() => (invalid ? null : { next: nextRunAfter(mask, new Date()), perMonth: runsPerMonth(mask) }), [mask, invalid]);
  const patch = formPatch(source, { enabled, mask, url });
  const overridden = source.url !== source.defaultUrl && source.url !== "";

  const changeKind = (kind: ScheduleKind) => setSchedule(kind === "custom" ? { kind: "custom", mask } : DEFAULTS[kind]);

  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(patch); }} className="space-y-5">
      <div className="flex items-center gap-2">
        <Switch id={`${id}-enabled`} checked={enabled} disabled={busy} onCheckedChange={setEnabled} />
        <Label htmlFor={`${id}-enabled`} className="font-normal">{td("onSchedule")}</Label>
      </div>

      <div className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-kind`}>{td("kind")}</Label>
          <NativeSelect id={`${id}-kind`} value={schedule.kind} onChange={(e) => changeKind(e.target.value as ScheduleKind)}>
            {(["minutes", "hourly", "hours", "daily", "custom"] as const).map((k) => <option key={k} value={k}>{td(`kinds.${k}`)}</option>)}
          </NativeSelect>
        </div>
        <ScheduleFields schedule={schedule} onChange={setSchedule} idPrefix={id} />
        <p className="text-[13px]">
          {invalid ? <span className="text-destructive">{t("errors.INVALID_CRON", { detail: invalid })}</span> : preview && (
            <span className="text-muted-foreground">
              {preview.next && <>{td("preview", { time: "" })}<LocalTime iso={preview.next.toISOString()} locale={locale} /> · </>}
              {td("runsPerMonth", { count: preview.perMonth })}
            </span>
          )}
        </p>
      </div>

      <details className="group rounded-lg border border-border px-3 py-2">
        <summary className="cursor-pointer text-sm font-medium select-none">{td("address")}</summary>
        <div className="mt-3 space-y-2">
          <Input id={`${id}-url`} aria-label={td("address")} className="font-mono" dir="ltr" lang="en" value={url} placeholder={source.defaultUrl} disabled={busy} onChange={(e) => setUrl(e.target.value)} />
          <p className="text-xs break-all text-muted-foreground">{source.defaultUrl ? td("defaultIs", { url: source.defaultUrl }) : td("noDefault")}</p>
          {overridden && (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs text-warning">{td("overridden")}</p>
              {source.defaultUrl && <Button type="button" size="sm" variant="ghost" onClick={() => setUrl(source.defaultUrl)}>{td("useDefault")}</Button>}
            </div>
          )}
        </div>
      </details>

      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>{ta("cancel")}</Button>
        <Button type="submit" disabled={busy || invalid !== null || Object.keys(patch).length === 0}>{t("save")}</Button>
      </div>
    </form>
  );
}

/** The admin's Rates tab: the sources at a glance, each edited in a dialog. Polls while a source runs. */
export function RatesPanel({ locale }: { locale: string }) {
  const t = useTranslations("settings.rates");
  const tr = useTranslations("rates");
  const [data, setData] = useState<AdminRatesBody | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  const save = async (id: string, patch: Patch) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/rates/${id}`, jsonBody("PATCH", patch));
      const body = (await res.json().catch(() => ({}))) as { error?: string; detail?: string };
      if (!res.ok) {
        setSaveError(body.error === "INVALID_CRON" ? t("errors.INVALID_CRON", { detail: body.detail ?? "" }) : body.error === "INVALID_URL" ? t("errors.INVALID_URL") : t("errors.generic"));
        return;
      }
      toast.success(t("saved"));
      setEditing(null);
      await load();
    } catch {
      setSaveError(t("errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  const source = data?.sources.find((s) => s.id === editing) ?? null;
  return (
    <section className="space-y-4">
      <RatesControls schedule={data?.schedule ?? true} baseUrl={data?.baseUrl} anyRunning={anyRunning} onRefreshAll={() => void refresh()} />
      {failed && <p className="text-sm text-destructive">{t("loadFailed")}</p>}
      {data && <RatesTable sources={data.sources} locale={locale} onRefresh={(id) => void refresh(id)} onEdit={(id) => { setSaveError(null); setEditing(id); }} />}
      <Dialog open={source !== null} onOpenChange={(open) => { if (!open && !busy) setEditing(null); }}>
        {source && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{tr(`sources.${source.id}`)}</DialogTitle>
              <DialogDescription>{t("dialog.description")}</DialogDescription>
            </DialogHeader>
            <RateSourceForm key={source.id} source={source} locale={locale} error={saveError} busy={busy} onSave={(p) => void save(source.id, p)} onCancel={() => setEditing(null)} />
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}
