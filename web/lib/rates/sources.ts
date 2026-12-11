/**
 * The rate sources: one per XML file the office's currency service publishes. Phase A reads every
 * one of them from currency itself (its address is deployment config, MAKOR_RATES_BASE_URL), so
 * Makor never calls a rate provider; the files are mirrored, never normalised — `direction` and
 * `base` say how to read a row's `rate`.
 */

/** Also the order of every list, page tab and API answer. */
export const RATE_SOURCE_IDS = ["boi", "fixer", "oxr", "frankfurter", "coinmarket"] as const;
export type RateSourceId = (typeof RATE_SOURCE_IDS)[number];

/**
 * `units_per_base`: 1 `base` buys `rate` units of the code (Fixer: 1 ILS = 1.105206 AED).
 * `base_per_unit`: `unit` units of the code cost `rate` of `base` (BOI: 100 JPY = 2.0657 ILS).
 */
export type Direction = "units_per_base" | "base_per_unit";

export interface RateSourceDef {
  id: RateSourceId;
  /** The file's name under currency's data directory. */
  file: string;
  /** The row element: the four API files write EXCHANGE (with NAME), boi.xml writes CURRENCY (without). */
  row: "EXCHANGE" | "CURRENCY";
  hasName: boolean;
  direction: Direction;
  base: "ILS" | "USD";
  /** Fewer rows than this is a broken file, never written over a good snapshot. */
  minRows: number;
  /** `last_update` older than this reads as stale. */
  staleAfterMs: number;
  /** Lands a minute or more after currency rewrites the file. */
  defaultCron: string;
  /** LAST_UPDATE is a moment (`YYYY-MM-DD HH:MM:SS`, Israeli time) or, in boi.xml, the rate date. */
  lastUpdate: "datetime" | "date";
  /** Country flags before the codes: fiat only — crypto tickers reuse currency codes (MNT, RON). */
  flags: boolean;
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const RATE_SOURCES: Record<RateSourceId, RateSourceDef> = {
  // Hourly, though currency writes boi.xml once a day: reading currency costs nothing, and the
  // observed write time (~19:04) does not match the mask in currency's repository.
  // Stale after 4 days: a rate date, and the Bank of Israel does not publish on weekends and holidays.
  boi: { id: "boi", file: "boi.xml", row: "CURRENCY", hasName: false, direction: "base_per_unit", base: "ILS", minRows: 10, staleAfterMs: 4 * DAY, defaultCron: "20 * * * *", lastUpdate: "date", flags: true },
  // currency: */5 * * * *
  fixer: { id: "fixer", file: "fixer.xml", row: "EXCHANGE", hasName: true, direction: "units_per_base", base: "ILS", minRows: 100, staleAfterMs: 30 * MIN, defaultCron: "1-59/5 * * * *", lastUpdate: "datetime", flags: true },
  // currency: 3 * * * * (the free plan's 1000 requests a month allow no more)
  oxr: { id: "oxr", file: "oxr.xml", row: "EXCHANGE", hasName: true, direction: "units_per_base", base: "ILS", minRows: 100, staleAfterMs: 3 * HOUR, defaultCron: "5 * * * *", lastUpdate: "datetime", flags: true },
  // currency: 7 */2 * * *
  frankfurter: { id: "frankfurter", file: "frankfurter.xml", row: "EXCHANGE", hasName: true, direction: "units_per_base", base: "ILS", minRows: 100, staleAfterMs: 6 * HOUR, defaultCron: "10 */2 * * *", lastUpdate: "datetime", flags: true },
  // currency: */15 * * * *
  coinmarket: { id: "coinmarket", file: "coinmarket.xml", row: "EXCHANGE", hasName: true, direction: "base_per_unit", base: "USD", minRows: 100, staleAfterMs: HOUR, defaultCron: "2-59/15 * * * *", lastUpdate: "datetime", flags: false },
};

/** The source's file under the currency service's data directory (MAKOR_RATES_BASE_URL, with its
 * trailing slash); "" when the deployment names none — the admin then sets each source's URL. */
export const defaultUrl = (id: RateSourceId, baseUrl: string | null) => (baseUrl ? `${baseUrl}${RATE_SOURCES[id].file}` : "");

export const isRateSourceId = (v: string): v is RateSourceId => (RATE_SOURCE_IDS as readonly string[]).includes(v);
