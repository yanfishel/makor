import { getConfig } from "@/lib/config";
import { nextRunAfter, validateCron } from "@/lib/rates/cron";
import { getRateSource, getRatesDb } from "@/lib/rates/db";
import { startRateRefresh } from "@/lib/rates/refresh";
import { RATE_SOURCE_IDS, type RateSourceId } from "@/lib/rates/sources";

type Timer = unknown;

/** setTimeout's ceiling (~24.8 days): a longer delay fires after 1 ms. A monthly mask can be further away. */
export const MAX_TIMER_MS = 2 ** 31 - 1;

export interface RatesScheduleOptions {
  ids: readonly RateSourceId[];
  /** Read again every time a source is armed, so a saved change takes effect on rearm. */
  settings: (id: RateSourceId) => { enabled: boolean; cron: string };
  /** Starts a refresh; false when that source is still running. */
  run: (id: RateSourceId) => boolean;
  now?: () => Date;
  setTimer?: (fn: () => void, ms: number) => Timer;
  clearTimer?: (timer: Timer) => void;
  log?: Pick<Console, "info" | "error">;
}

export interface RatesSchedule { rearm(id: RateSourceId): void; stop(): void }

/**
 * One timer per enabled source, armed for its mask's next run and re-armed from the clock each
 * time it fires, whatever the refresh does — the pattern of the registries' daily schedule: no
 * interval, no drift after a restart or a slow run, and a timer firing a few ms early does not run
 * twice. A disabled source or an invalid mask arms nothing.
 */
export function scheduleRateSources(opts: RatesScheduleOptions): RatesSchedule {
  const now = opts.now ?? (() => new Date());
  const setTimer = opts.setTimer ?? ((fn, ms) => { const t = setTimeout(fn, ms); t.unref(); return t; });
  const clearTimer = opts.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
  const log = opts.log ?? console;
  const timers = new Map<RateSourceId, Timer>();

  const disarm = (id: RateSourceId) => {
    if (timers.has(id)) clearTimer(timers.get(id));
    timers.delete(id);
  };
  const arm = (id: RateSourceId, after: number) => {
    disarm(id);
    const { enabled, cron } = opts.settings(id);
    if (!enabled) { log.info(`rates: ${id} disabled, not scheduled`); return; }
    const invalid = validateCron(cron);
    const next = invalid ? null : nextRunAfter(cron, new Date(after));
    if (!next) { log.error(`rates: ${id} not scheduled, mask "${cron}": ${invalid ?? "never runs"}`); return; }
    const wait = Math.max(0, next.getTime() - now().getTime());
    // Too far for one timer: wake up once on the way, run nothing, and arm again from the same point.
    if (wait > MAX_TIMER_MS) timers.set(id, setTimer(() => { timers.delete(id); arm(id, after); }, MAX_TIMER_MS));
    else timers.set(id, setTimer(() => fire(id, next.getTime()), wait));
  };
  const fire = (id: RateSourceId, due: number) => {
    timers.delete(id);
    try {
      if (!opts.run(id)) log.info(`rates: ${id} skipped, still running`);
    } catch (err) {
      log.error(`rates: ${id} failed to start: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      // From whichever is later, the clock or the due time: an early timer would find this run still ahead.
      arm(id, Math.max(now().getTime(), due));
    }
  };

  for (const id of opts.ids) arm(id, now().getTime());
  return {
    rearm: (id) => arm(id, now().getTime()),
    stop: () => { for (const id of [...timers.keys()]) disarm(id); },
  };
}

// One schedule per process, kept on globalThis like the registries' one, so a second register() (Next dev) does not arm twice.
const g = globalThis as unknown as { __makorRatesSchedule?: RatesSchedule };

/** Called once at server start (instrumentation.ts): arms every source when MAKOR_RATES_SCHEDULE=on. */
export function startRatesSchedule(): void {
  if (!getConfig().ratesSchedule || g.__makorRatesSchedule) return;
  const db = getRatesDb();
  g.__makorRatesSchedule = scheduleRateSources({
    ids: RATE_SOURCE_IDS,
    settings: (id) => getRateSource(db, id),
    run: (id) => startRateRefresh(db, id, fetch) !== null,
  });
}

/** After the admin saves a source's settings; a no-op when the schedule is off. */
export function rearmRateSource(id: RateSourceId): void {
  g.__makorRatesSchedule?.rearm(id);
}
