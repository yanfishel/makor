import type { Range } from "@/components/DateRangeField";

const pad = (n: number) => String(n).padStart(2, "0");
const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The first of this month through today, in the viewer's zone: what a report opens on. */
export function monthRange(now: Date = new Date()): Range {
  return { from: `${day(now).slice(0, 7)}-01`, to: day(now) };
}

/** The query a report route takes. The route needs both bounds, so the field's open side ("all time", or half a
 * range) becomes the earliest possible day or today. */
export function periodQuery(range: Range, now: Date = new Date()): string {
  return new URLSearchParams({ from: range.from || "1970-01-01", to: range.to || day(now) }).toString();
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The period an address names (`?from=&to=`, as a report's Documents link writes it), else this month: a malformed
 * or missing bound drops the pair, so a half-read link never opens on a period nobody asked for. */
export function rangeFromSearch(params: URLSearchParams, now: Date = new Date()): Range {
  const from = params.get("from") ?? "", to = params.get("to") ?? "";
  return DAY.test(from) && DAY.test(to) && from <= to ? { from, to } : monthRange(now);
}
