/* Israeli wall-clock time, with no imports: lib/config.ts (through the registries' refresh-time),
 * the registries schedule and the rates module all read it. */

/** The registries and the rate sources publish on Israeli time, so schedules and stamps keep it across the clock changes. */
export const ISRAEL_TIME_ZONE = "Asia/Jerusalem";

/** How far the zone's wall clock is ahead of UTC at that instant, in ms. */
export function zoneOffsetMs(instant: number, timeZone: string = ISRAEL_TIME_ZONE): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })
      .formatToParts(new Date(instant)).map((p) => [p.type, p.value]),
  );
  const wall = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return wall - Math.floor(instant / 1000) * 1000;
}

/** The UTC instant at which Israel's clock reads this wall time (month 1–12). The offset is looked
 * up twice, so a wall time right after a clock change takes the offset in force then. */
export function israelWallToInstant(y: number, mo: number, d: number, h = 0, mi = 0, s = 0): number {
  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  const first = wall - zoneOffsetMs(wall);
  return wall - zoneOffsetMs(first);
}

/** The same instant as ISO 8601 UTC without milliseconds: `2026-12-11T17:00:02Z`. */
export function israelWallToIso(y: number, mo: number, d: number, h: number, mi: number, s: number): string {
  return new Date(israelWallToInstant(y, mo, d, h, mi, s)).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/**
 * The same, for a stamp written at about `near`: in the autumn fall-back hour Israel's clock reads
 * 01:00–01:59 twice, and the later reading of the two that is not after `near` (plus a few minutes
 * of clock skew) is the one meant. Any other wall time has one instant, and that is returned.
 */
export function israelWallToIsoNear(y: number, mo: number, d: number, h: number, mi: number, s: number, near: Date): string {
  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  const candidates = [...new Set([zoneOffsetMs(wall - 12 * 3_600_000), zoneOffsetMs(wall + 12 * 3_600_000)])]
    .map((offset) => ({ offset, instant: wall - offset }))
    .filter((c) => zoneOffsetMs(c.instant) === c.offset)
    .map((c) => c.instant)
    .sort((a, b) => a - b);
  if (candidates.length < 2) return israelWallToIso(y, mo, d, h, mi, s);
  const limit = near.getTime() + 5 * 60_000;
  const chosen = candidates.filter((c) => c <= limit).at(-1) ?? candidates[0];
  return new Date(chosen).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** An instant as Israel's wall clock, `YYYY-MM-DD HH:MM:SS` — how currency stamps LAST_UPDATE. */
export function isoToIsraelWall(iso: string): string {
  const t = Date.parse(iso);
  return new Date(t + zoneOffsetMs(t)).toISOString().slice(0, 19).replace("T", " ");
}
