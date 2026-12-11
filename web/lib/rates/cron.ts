import { Cron } from "croner";
import { israelWallToInstant, ISRAEL_TIME_ZONE } from "@/lib/israel-time";

/*
 * The rate sources' schedules: classic 5-field cron masks, evaluated on Israeli time. croner only
 * computes instants here — it never owns a timer (schedule.ts arms its own, so a test can drive it).
 */

const cronOf = (mask: string) => new Cron(mask, { timezone: ISRAEL_TIME_ZONE, mode: "5-part", paused: true });

/** null when valid, else a short reason: exactly five fields (no seconds, no `@hourly`) that croner accepts. */
export function validateCron(mask: string): string | null {
  const fields = mask.trim().split(/\s+/).filter(Boolean);
  if (fields.length !== 5) return "A mask has exactly five fields: minute, hour, day of month, month, day of week";
  try {
    cronOf(fields.join(" "));
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

/** The first run strictly after `after`; null for an invalid mask or one that never runs again. */
export function nextRunAfter(mask: string, after: Date): Date | null {
  if (validateCron(mask) !== null) return null;
  return cronOf(mask).nextRun(after);
}

export function nextRuns(mask: string, after: Date, n: number): Date[] {
  if (validateCron(mask) !== null) return [];
  return cronOf(mask).nextRuns(n, after);
}

// January 2027 on Israel's clock: 31 days with no clock change in them, so the figure is the same
// whatever today's date, and every day the mask runs on has the same number of runs.
const DAYS = 31;
const dayStart = (d: number) => israelWallToInstant(2027, 1, 1 + d);

/**
 * Runs in a 31-day month: the number a source's quota is weighed against (phase C). Counts one
 * day's runs and multiplies by the days the mask runs on — at most ~1,500 steps, where walking
 * every run of `* * * * *` would block the one Node process for most of a second.
 */
export function runsPerMonth(mask: string): number {
  if (validateCron(mask) !== null) return 0;
  const cron = cronOf(mask);
  const runsIn = (from: number, to: number, limit: number) => {
    let count = 0;
    let t: Date | null = new Date(from - 1);
    while (count < limit && (t = cron.nextRun(t)) && t.getTime() < to) count++;
    return count;
  };
  let perDay = 0;
  let days = 0;
  for (let d = 0; d < DAYS; d++) {
    if (runsIn(dayStart(d), dayStart(d + 1), 1) === 0) continue;
    if (days === 0) perDay = runsIn(dayStart(d), dayStart(d + 1), 24 * 60);
    days++;
  }
  return perDay * days;
}
