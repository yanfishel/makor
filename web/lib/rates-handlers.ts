import { requireAdmin } from "@/lib/admin-handlers";
import { apiError, json, readJson } from "@/lib/http";
import { nextRuns, runsPerMonth, validateCron } from "@/lib/rates/cron";
import type { RateRow } from "@/lib/rates/parse";
import { defaultRateUrl, getRateSource, getRates, getStoredRows, listRateSources, updateRateSettings, type RateSourceState, type RatesDb } from "@/lib/rates/db";
import { runningRateSources, startRateRefresh } from "@/lib/rates/refresh";
import { RATE_SOURCE_IDS, RATE_SOURCES, isRateSourceId, type RateSourceId } from "@/lib/rates/sources";
import { ratesXml } from "@/lib/rates/xml";
import type { Http } from "@/lib/registries/fetch";
import { toApiSource, type ApiRateSource } from "@/lib/rates/view";
import { withApiPrincipal, type ReadDeps } from "@/lib/usage-handlers";

export interface RatesDeps extends ReadDeps { ratesDb: () => RatesDb }
export interface ApiRatesBody { sources: (ApiRateSource & { count: number | null })[] }
export interface ApiRatesSourceBody extends ApiRateSource { rates: RateRow[] }

const nowOf = (deps: ReadDeps) => (deps.now ?? (() => new Date()))();

/** GET /api/v1/rates — every source's state, in order. Any key, client keys included; not metered as usage. */
export const handleApiRates = (request: Request, deps: RatesDeps) => withApiPrincipal(request, deps, "rates", () => {
  const now = nowOf(deps);
  return json(200, { sources: listRateSources(deps.ratesDb()).map((s) => ({ ...toApiSource(s, now), count: s.rowCount })) } satisfies ApiRatesBody);
});

/**
 * GET /api/v1/rates/{source}[?format=json|xml][&download=1] — the source's file mirrored: its rows in
 * file order. `format=xml` is the file itself in currency's format, byte for byte; `download=1` adds
 * a Content-Disposition file name.
 */
export const handleApiRatesSource = (request: Request, source: string, deps: RatesDeps) => withApiPrincipal(request, deps, "rates", () => {
  if (!isRateSourceId(source)) return apiError(404, "UNKNOWN_SOURCE", `No rate source "${source}"`);
  const params = new URL(request.url).searchParams;
  const format = params.get("format") ?? "json";
  if (format !== "json" && format !== "xml") return apiError(400, "INVALID_FORMAT", "format is json or xml");
  const download = params.get("download") === "1";
  const db = deps.ratesDb();
  const state = getRateSource(db, source);
  // Nothing to show must not read as an empty, successful answer.
  if (!state.fetchedAt) return apiError(503, "RATES_NOT_LOADED", `The ${source} rates have not been loaded yet`, { last_error: state.error });
  const disposition: Record<string, string> = download ? { "content-disposition": `attachment; filename="${source}.${format}"` } : {};
  if (format === "xml") {
    // fetchedAt set means a good file was stored, and a good file always has its LAST_UPDATE.
    const body = ratesXml(RATE_SOURCES[source], state.lastUpdate ?? "", getStoredRows(db, source));
    return new Response(body, { status: 200, headers: { "content-type": "application/xml; charset=utf-8", ...disposition } });
  }
  const body = { ...toApiSource(state, nowOf(deps)), rates: getRates(db, source) } satisfies ApiRatesSourceBody;
  return download ? new Response(JSON.stringify(body, null, 2), { status: 200, headers: { "content-type": "application/json", ...disposition } }) : json(200, body);
});

export interface RatesAdminDeps extends RatesDeps {
  http: Http;
  /** Re-arms a source's timer after its settings change; absent (tests, schedule off) = nothing to re-arm. */
  rearm?: (id: RateSourceId) => void;
}

/** A source for the admin's tab: its settings and last run, whether it runs now, and what its mask means. */
export interface AdminRateSource extends RateSourceState {
  running: boolean; nextRuns: string[]; runsPerMonth: number | null;
  /** What `url` falls back to when no address is saved ("" without MAKOR_RATES_BASE_URL). */
  defaultUrl: string;
}
/** `baseUrl`: MAKOR_RATES_BASE_URL, so the tab can warn when the server names none. */
export interface AdminRatesBody { schedule: boolean; baseUrl: string | null; sources: AdminRateSource[] }

function toAdmin(state: RateSourceState, now: Date, defaultUrl: string): AdminRateSource {
  const active = state.enabled && validateCron(state.cron) === null;
  return {
    ...state,
    running: runningRateSources().includes(state.id),
    nextRuns: active ? nextRuns(state.cron, now, 3).map((d) => d.toISOString()) : [],
    runsPerMonth: active ? runsPerMonth(state.cron) : null,
    defaultUrl,
  };
}

/** GET /api/admin/rates — every source; `schedule` says whether MAKOR_RATES_SCHEDULE arms the timers at all. */
export const handleAdminRates = (request: Request, deps: RatesAdminDeps) => requireAdmin(request, deps, () => {
  const now = nowOf(deps);
  const db = deps.ratesDb();
  return json(200, { schedule: deps.config.ratesSchedule, baseUrl: deps.config.ratesBaseUrl, sources: listRateSources(db).map((s) => toAdmin(s, now, defaultRateUrl(db, s.id))) } satisfies AdminRatesBody);
});

function isHttpUrl(v: string): boolean {
  try {
    const u = new URL(v);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/** PATCH /api/admin/rates/{source} — `{enabled?, cron?, url?}` (`url: null` goes back to the default), all validated before anything is saved. */
export const handleAdminRateSettings = (request: Request, source: string, deps: RatesAdminDeps) => requireAdmin(request, deps, async () => {
  if (!isRateSourceId(source)) return apiError(404, "UNKNOWN_SOURCE", `No rate source "${source}"`);
  const body = await readJson<Record<string, unknown>>(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) return apiError(400, "INVALID_BODY");
  const { enabled, cron, url } = body;
  if (enabled === undefined && cron === undefined && url === undefined) return apiError(400, "INVALID_BODY", "Nothing to change");
  if (enabled !== undefined && typeof enabled !== "boolean") return apiError(400, "INVALID_BODY", "enabled must be true or false");
  if (cron !== undefined && typeof cron !== "string") return apiError(400, "INVALID_BODY", "cron must be a string");
  if (url !== undefined && url !== null && typeof url !== "string") return apiError(400, "INVALID_BODY", "url must be a string or null");
  const mask = cron?.trim().split(/\s+/).join(" ");
  const cronError = mask === undefined ? null : validateCron(mask);
  if (cronError) return apiError(400, "INVALID_CRON", cronError);
  const address = typeof url === "string" ? url.trim() : url;
  if (typeof address === "string" && !isHttpUrl(address)) return apiError(400, "INVALID_URL", "An http or https address");
  const db = deps.ratesDb();
  const state = updateRateSettings(db, source, { enabled, cron: mask, url: address });
  deps.rearm?.(source);
  return json(200, toAdmin(state, nowOf(deps), defaultRateUrl(db, source)) satisfies AdminRateSource);
});

/** POST /api/admin/rates/refresh — `{source?}`: one source (409 while it runs), or every source not running. Answers at once. */
export const handleAdminRatesRefresh = (request: Request, deps: RatesAdminDeps) => requireAdmin(request, deps, async () => {
  const body = (await readJson<{ source?: unknown }>(request)) ?? {};
  const source = typeof body === "object" && body !== null ? body.source : undefined;
  const db = deps.ratesDb();
  if (source !== undefined) {
    if (typeof source !== "string" || !isRateSourceId(source)) return apiError(404, "UNKNOWN_SOURCE", `No rate source "${String(source)}"`);
    return startRateRefresh(db, source, deps.http) ? json(202, { started: [source] }) : apiError(409, "RATES_REFRESH_RUNNING", `The ${source} rates are already being refreshed`);
  }
  const started = RATE_SOURCE_IDS.filter((id) => startRateRefresh(db, id, deps.http) !== null);
  return json(202, { started });
});
