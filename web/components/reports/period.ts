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

/** The period an address names (`?from=&to=`, as a report's Documents link or the client page writes it), else this
 * month. An empty bound is an open side (`from=&to=` is all time); a malformed one, a missing pair or a backwards
 * range drops the pair, so a half-read link never opens on a period nobody asked for. */
export function rangeFromSearch(params: URLSearchParams, now: Date = new Date()): Range {
  if (!params.has("from") || !params.has("to")) return monthRange(now);
  const from = params.get("from") ?? "", to = params.get("to") ?? "";
  // A start past today with an open end would become "from > today" in the query, which the report route refuses.
  if ((from && !DAY.test(from)) || (to && !DAY.test(to)) || (from && to && from > to) || (from && !to && from > day(now))) return monthRange(now);
  return { ...(from ? { from } : {}), ...(to ? { to } : {}) };
}

/** An address's search with the period written in, its other parameters kept: an open side as an empty bound. */
export function periodSearch(search: string, range: Range): string {
  const params = new URLSearchParams(search);
  params.set("from", range.from ?? ""); params.set("to", range.to ?? "");
  return `?${params.toString()}`;
}
