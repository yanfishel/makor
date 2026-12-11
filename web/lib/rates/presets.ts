/**
 * The schedules an admin picks from in Settings → Rates, and the cron mask each one is. A mask that
 * is none of them stays a custom mask, shown and edited as such — nothing is rounded to a preset.
 * Pure, no imports: the settings dialog runs it in the browser.
 */

export const MINUTE_STEPS = [5, 10, 15, 20, 30] as const;
export const HOUR_STEPS = [2, 3, 4, 6, 12] as const;

export type Schedule =
  | { kind: "minutes"; every: number; from: number }
  | { kind: "hourly"; minute: number }
  | { kind: "hours"; every: number; minute: number }
  | { kind: "daily"; hour: number; minute: number }
  | { kind: "custom"; mask: string };

export type ScheduleKind = Schedule["kind"];

const NUM = /^\d{1,2}$/;
const int = (v: string) => (NUM.test(v) ? Number(v) : NaN);
const inRange = (n: number, lo: number, hi: number) => Number.isInteger(n) && n >= lo && n <= hi;

export function parseSchedule(mask: string): Schedule {
  const custom: Schedule = { kind: "custom", mask };
  const f = mask.trim().split(/\s+/);
  if (f.length !== 5 || f[2] !== "*" || f[3] !== "*" || f[4] !== "*") return custom;
  const [min, hour] = f;

  if (hour === "*") {
    // */N or M-59/N: every N minutes from minute M
    const step = /^(?:\*|(\d{1,2})-59)\/(\d{1,2})$/.exec(min);
    if (step) {
      const every = Number(step[2]);
      const from = step[1] === undefined ? 0 : Number(step[1]);
      if ((MINUTE_STEPS as readonly number[]).includes(every) && inRange(from, 0, every - 1) && (from > 0 || step[1] === undefined)) return { kind: "minutes", every, from };
      return custom;
    }
    const minute = int(min);
    return inRange(minute, 0, 59) ? { kind: "hourly", minute } : custom;
  }

  const minute = int(min);
  if (!inRange(minute, 0, 59)) return custom;
  const hours = /^\*\/(\d{1,2})$/.exec(hour);
  if (hours) {
    const every = Number(hours[1]);
    return (HOUR_STEPS as readonly number[]).includes(every) ? { kind: "hours", every, minute } : custom;
  }
  const h = int(hour);
  return inRange(h, 0, 23) ? { kind: "daily", hour: h, minute } : custom;
}

export function scheduleMask(s: Schedule): string {
  switch (s.kind) {
    case "minutes": return s.from === 0 ? `*/${s.every} * * * *` : `${s.from}-59/${s.every} * * * *`;
    case "hourly": return `${s.minute} * * * *`;
    case "hours": return `${s.minute} */${s.every} * * *`;
    case "daily": return `${s.minute} ${s.hour} * * *`;
    case "custom": return s.mask.trim().split(/\s+/).join(" ");
  }
}
