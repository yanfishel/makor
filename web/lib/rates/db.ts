import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { getConfig } from "@/lib/config";
import type { ParsedFile, RateRow, StoredRow } from "@/lib/rates/parse";
import { RATE_SOURCE_IDS, RATE_SOURCES, defaultUrl, type RateSourceId } from "@/lib/rates/sources";

/**
 * The latest snapshot of each rate source, its status and the admin's settings: a file of its own
 * next to makor.sqlite3, like registries.sqlite3. No migrations — the tables are created on open.
 * Losing the file costs only the custom schedules, which fall back to the defaults in sources.ts.
 */
export type RatesDb = Database.Database;

export type RateStatus = "never" | "ok" | "error";

export interface RateSourceState {
  id: RateSourceId;
  enabled: boolean;
  cron: string;
  /** "" when neither the admin nor MAKOR_RATES_BASE_URL gives one: the source is then not fetched. */
  url: string;
  status: RateStatus;
  /** The stored file's LAST_UPDATE: ISO UTC, or the rate date for boi. */
  lastUpdate: string | null;
  /** When the stored snapshot was fetched (ISO UTC); a failure never moves it. */
  fetchedAt: string | null;
  rowCount: number | null;
  error: string | null;
  errorAt: string | null;
  durationMs: number | null;
  /** Set when the URL changed: the next file is stored without the "never older than the last one" check. */
  baselineReset: boolean;
}

// The base URL rides on the connection itself: Next dev loads this module once per route while
// getRatesDb() shares one connection through globalThis, so module-level state would be another
// route's copy, empty. Read per call, so a changed setting takes effect on restart.
type WithBase = RatesDb & { makorRatesBaseUrl?: string | null };
const baseOf = (db: RatesDb) => (db as WithBase).makorRatesBaseUrl ?? null;

export function openRatesDb(file: string, opts: { baseUrl?: string | null } = {}): RatesDb {
  mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("busy_timeout = 5000");
  db.exec(`create table if not exists rate_sources (
    id text primary key, enabled integer, cron text, url text, status text not null default 'never',
    last_update text, fetched_at text, row_count integer, error text, error_at text, duration_ms integer, baseline_reset integer)`);
  const sourceColumns = db.prepare("select name from pragma_table_info('rate_sources')").all() as { name: string }[];
  if (!sourceColumns.some((c) => c.name === "baseline_reset")) db.exec("alter table rate_sources add column baseline_reset integer");
  (db as WithBase).makorRatesBaseUrl = opts.baseUrl ?? null;
  db.exec("create table if not exists rates (source text not null, position integer not null, code text not null, name text, unit integer not null, rate real not null, rate_text text, primary key (source, position))");
  // A file from before rate_text: add the column; its rows read the stored number until the next fetch.
  const columns = db.prepare("select name from pragma_table_info('rates')").all() as { name: string }[];
  if (!columns.some((c) => c.name === "rate_text")) db.exec("alter table rates add column rate_text text");
  return db;
}

// Survives Next dev's module re-imports, as getDb() does.
const g = globalThis as unknown as { __makorRatesDb?: RatesDb };
export function getRatesDb(): RatesDb {
  const config = getConfig();
  g.__makorRatesDb ??= openRatesDb(path.join(config.dataDir, "rates.sqlite3"), { baseUrl: config.ratesBaseUrl });
  return g.__makorRatesDb;
}

interface SourceRow { id: string; enabled: number | null; cron: string | null; url: string | null; status: RateStatus; last_update: string | null; fetched_at: string | null; row_count: number | null; error: string | null; error_at: string | null; duration_ms: number | null; baseline_reset: number | null }

/** A missing row, or a setting never changed (null), reads as the source's default. */
function toState(id: RateSourceId, r: SourceRow | undefined, baseUrl: string | null): RateSourceState {
  return {
    id,
    enabled: r?.enabled == null ? true : r.enabled === 1,
    cron: r?.cron ?? RATE_SOURCES[id].defaultCron,
    url: r?.url ?? defaultUrl(id, baseUrl),
    status: r?.status ?? "never",
    lastUpdate: r?.last_update ?? null,
    fetchedAt: r?.fetched_at ?? null,
    rowCount: r?.row_count ?? null,
    error: r?.error ?? null,
    errorAt: r?.error_at ?? null,
    durationMs: r?.duration_ms ?? null,
    baselineReset: r?.baseline_reset === 1,
  };
}

export function getRateSource(db: RatesDb, id: RateSourceId): RateSourceState {
  return toState(id, db.prepare("select * from rate_sources where id = ?").get(id) as SourceRow | undefined, baseOf(db));
}

export function listRateSources(db: RatesDb): RateSourceState[] {
  const rows = new Map((db.prepare("select * from rate_sources").all() as SourceRow[]).map((r) => [r.id, r]));
  return RATE_SOURCE_IDS.map((id) => toState(id, rows.get(id), baseOf(db)));
}

/** The address a source falls back to when no URL is saved for it. */
export const defaultRateUrl = (db: RatesDb, id: RateSourceId) => defaultUrl(id, baseOf(db));

export function getRates(db: RatesDb, id: RateSourceId): RateRow[] {
  return db.prepare("select code, name, unit, rate from rates where source = ? order by position").all(id) as RateRow[];
}

/** The rows with the rate text as the file printed it (null for a snapshot taken before it was kept): what the XML is written from. */
export function getStoredRows(db: RatesDb, id: RateSourceId): StoredRow[] {
  return db.prepare("select code, name, unit, rate, rate_text as rateText from rates where source = ? order by position").all(id) as StoredRow[];
}

const ensureRow = (db: RatesDb, id: RateSourceId) => db.prepare("insert into rate_sources (id) values (?) on conflict(id) do nothing").run(id);

/** One transaction: a reader on another connection sees the old snapshot or the new one, never half. */
export function saveSnapshot(db: RatesDb, id: RateSourceId, file: ParsedFile, durationMs: number, now: Date): void {
  const insert = db.prepare("insert into rates (source, position, code, name, unit, rate, rate_text) values (?, ?, ?, ?, ?, ?, ?)");
  db.transaction(() => {
    db.prepare("delete from rates where source = ?").run(id);
    file.rows.forEach((r, i) => insert.run(id, i, r.code, r.name, r.unit, r.rate, r.rateText ?? null));
    ensureRow(db, id);
    db.prepare("update rate_sources set status = 'ok', last_update = ?, fetched_at = ?, row_count = ?, duration_ms = ?, error = null, error_at = null, baseline_reset = null where id = ?")
      .run(file.lastUpdate, now.toISOString(), file.rows.length, durationMs, id);
  })();
}

/** Keeps the rows, last_update and fetched_at: they still describe the snapshot being served. */
export function markRateFailed(db: RatesDb, id: RateSourceId, error: string, durationMs: number, now: Date): void {
  db.transaction(() => {
    ensureRow(db, id);
    db.prepare("update rate_sources set status = 'error', error = ?, error_at = ?, duration_ms = ? where id = ?").run(error, now.toISOString(), durationMs, id);
  })();
}

/**
 * Stores the admin's settings as given (the handler validates them); `url: null` drops a saved
 * address. A different effective URL sets baseline_reset, so the first file from the new address is
 * not refused as going back in time; last_update keeps describing the stored rows.
 */
export function updateRateSettings(db: RatesDb, id: RateSourceId, patch: { enabled?: boolean; cron?: string; url?: string | null }): RateSourceState {
  db.transaction(() => {
    const before = getRateSource(db, id);
    ensureRow(db, id);
    if (patch.enabled !== undefined) db.prepare("update rate_sources set enabled = ? where id = ?").run(patch.enabled ? 1 : 0, id);
    if (patch.cron !== undefined) db.prepare("update rate_sources set cron = ? where id = ?").run(patch.cron, id);
    if (patch.url !== undefined) {
      // null drops the saved address: the source reads its default again.
      db.prepare("update rate_sources set url = ? where id = ?").run(patch.url, id);
      const after = patch.url ?? defaultUrl(id, baseOf(db));
      if (after !== before.url) db.prepare("update rate_sources set baseline_reset = 1 where id = ?").run(id);
    }
  })();
  return getRateSource(db, id);
}
