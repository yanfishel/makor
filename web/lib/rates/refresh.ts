import { getRateSource, markRateFailed, saveSnapshot, type RatesDb } from "@/lib/rates/db";
import { parseRatesXml } from "@/lib/rates/parse";
import { RATE_SOURCES, type RateSourceId } from "@/lib/rates/sources";
import type { Http } from "@/lib/registries/fetch";

/** Honest on purpose, like the registries' fetch. */
export const RATES_USER_AGENT = "Makor rates refresh";
export const RATES_FETCH_TIMEOUT_MS = 30_000;
/** The largest file today is ~70 KB; anything near a megabyte is not a rates file. */
export const RATES_MAX_BYTES = 1_048_576;

/**
 * The file's text, or a throw. Messages never carry the URL: in phase C a provider's URL holds
 * its key, and the error is stored and served to API clients.
 */
export async function fetchRatesXml(http: Http, url: string): Promise<string> {
  const res = await http(url, { headers: { "user-agent": RATES_USER_AGENT }, signal: AbortSignal.timeout(RATES_FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if ((res.headers.get("content-type") ?? "").includes("text/html")) throw new Error("an HTML page instead of a rates file");
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > RATES_MAX_BYTES) {
      await reader.cancel();
      throw new Error(`the file is larger than ${RATES_MAX_BYTES} bytes`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** undici's network errors all read "fetch failed"; the cause's code (ECONNRESET, ENOTFOUND…) says
 * which. The code only — the cause's message names the host. */
function describeError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const code = (err.cause as { code?: unknown } | undefined)?.code;
  return typeof code === "string" && /^[A-Z0-9_]+$/.test(code) ? `${err.message} (${code})` : err.message;
}

/**
 * Refresh one source: fetch, parse, refuse a file older than the stored one, store. Any failure
 * is recorded on the source and the stored snapshot keeps serving. Logs the source id, outcome,
 * rows and duration only.
 */
export async function refreshRateSource(db: RatesDb, id: RateSourceId, http: Http, now: () => Date = () => new Date()): Promise<boolean> {
  const started = Date.now();
  const state = getRateSource(db, id);
  try {
    if (!state.url) throw new Error("no address: set MAKOR_RATES_BASE_URL or the source's URL");
    const file = parseRatesXml(RATE_SOURCES[id], await fetchRatesXml(http, state.url), now());
    // Both sides are in one source's own form (ISO UTC, or a date for boi), so strings compare in time order.
    if (state.lastUpdate && !state.baselineReset && file.lastUpdate < state.lastUpdate) throw new Error(`LAST_UPDATE went back from ${state.lastUpdate} to ${file.lastUpdate}`);
    saveSnapshot(db, id, file, Date.now() - started, now());
    console.info(`rates: ${id} ok, ${file.rows.length} rows in ${Date.now() - started} ms`);
    return true;
  } catch (err) {
    const message = describeError(err);
    markRateFailed(db, id, message, Date.now() - started, now());
    console.error(`rates: ${id} failed after ${Date.now() - started} ms: ${message}`);
    return false;
  }
}

// The sources being refreshed, kept on globalThis so Next dev's module re-imports see the same set.
const g = globalThis as unknown as { __makorRatesRunning?: Set<RateSourceId> };
const running = () => (g.__makorRatesRunning ??= new Set());

/** Starts one source in the background; null when that source is already running (a slow fetch never overlaps its next tick). */
export function startRateRefresh(db: RatesDb, id: RateSourceId, http: Http, now: () => Date = () => new Date()): Promise<boolean> | null {
  if (running().has(id)) return null;
  running().add(id);
  return refreshRateSource(db, id, http, now)
    .catch((err) => {
      // markRateFailed itself threw (the database): the run settles, the next tick tries again.
      console.error(`rates: ${id} run aborted: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    })
    .finally(() => running().delete(id));
}

export const runningRateSources = (): RateSourceId[] => [...running()];
