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
