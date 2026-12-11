import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { AuthError, type Principal } from "@/lib/auth";
import { getConfig } from "@/lib/config";
import { openDb } from "@/lib/db";
import { RateLimiter } from "@/lib/rate-limit";
import { markRateFailed, openRatesDb, saveSnapshot, type RatesDb } from "@/lib/rates/db";
import { isStale } from "@/lib/rates/view";
import { RATE_SOURCES } from "@/lib/rates/sources";
import { handleApiRates, handleApiRatesSource, type RatesDeps } from "@/lib/rates-handlers";
import { ensureUser } from "@/lib/users";
import { tmpRatesFile } from "./rates-fixtures";

const T0 = new Date("2026-12-11T17:01:00Z");
const MIN = 60_000;

describe("isStale", () => {
  it.each([["fixer", 30], ["coinmarket", 60], ["oxr", 180], ["frankfurter", 360]] as const)("%s turns stale after %i minutes", (id, minutes) => {
    const last = "2026-12-11T17:00:00Z";
    const at = (m: number) => new Date(Date.parse(last) + m * MIN);
    expect(isStale(RATE_SOURCES[id], last, at(minutes - 1))).toBe(false);
    expect(isStale(RATE_SOURCES[id], last, at(minutes + 1))).toBe(true);
  });
  it("reads boi's rate date as midnight in Israel and allows a weekend", () => {
    // Thursday 2026-12-10 00:00 IST = 2026-12-09T22:00Z; four days later = 2026-12-13T22:00Z.
    expect(isStale(RATE_SOURCES.boi, "2026-12-10", new Date("2026-12-13T21:59:00Z"))).toBe(false);
    expect(isStale(RATE_SOURCES.boi, "2026-12-10", new Date("2026-12-13T22:01:00Z"))).toBe(true);
  });
  it("a source never loaded is stale", () => expect(isStale(RATE_SOURCES.fixer, null, T0)).toBe(true));
});

const masterKey = randomBytes(32);
const viaKey: Principal = { userId: "user_a", apiKeyId: "k1", clientId: null, via: "api" };
const viaClientKey: Principal = { userId: "user_a", apiKeyId: "k2", clientId: "client_1", via: "api" };

function setup(principal: Principal | (() => never), rates: RatesDb | (() => never) = openRatesDb(tmpRatesFile()), env: Record<string, string> = {}): RatesDeps {
  const db = openDb(path.join(mkdtempSync(path.join(tmpdir(), "makor-rates-h-")), "t.sqlite3"));
  ensureUser(db, "user_a", T0);
  return {
    db, masterKey, now: () => T0, limiter: new RateLimiter(),
    principal: async () => (typeof principal === "function" ? principal() : principal),
    config: getConfig({ AUTH_MODE: "none", DATA_DIR: "/x", ...env }),
    ratesDb: typeof rates === "function" ? rates : () => rates,
  };
}
const get = (p: string) => new Request(`http://localhost${p}`);

const boiFile = { lastUpdate: "2026-12-11", rows: [{ code: "JPY", name: null, unit: 100, rate: 2.0657 }] };
const fixerFile = { lastUpdate: "2026-12-11T17:00:02Z", rows: [{ code: "AED", name: "UAE Dirham", unit: 1, rate: 1.105206 }, { code: "JPY", name: "Yen", unit: 1, rate: 48.54 }] };

describe("GET /api/v1/rates", () => {
  it("lists every source in order, a never-loaded one with nulls", async () => {
    const rates = openRatesDb(tmpRatesFile());
    saveSnapshot(rates, "fixer", fixerFile, 5, T0);
    const res = await handleApiRates(get("/api/v1/rates"), setup(viaKey, rates));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.sources.map((s: { source: string }) => s.source)).toEqual(["boi", "fixer", "oxr", "frankfurter", "coinmarket"]);
    expect(body.sources[0]).toEqual({ source: "boi", base: "ILS", direction: "base_per_unit", last_update: null, fetched_at: null, stale: true, count: null, error: null });
    expect(body.sources[1]).toEqual({ source: "fixer", base: "ILS", direction: "units_per_base", last_update: "2026-12-11T17:00:02Z", fetched_at: T0.toISOString(), stale: false, count: 2, error: null });
  });

  it("answers a client key too", async () => {
    expect((await handleApiRates(get("/api/v1/rates"), setup(viaClientKey))).status).toBe(200);
  });

  it("passes an auth refusal through, before opening the database", async () => {
    const res = await handleApiRates(get("/api/v1/rates"), setup(() => { throw new AuthError("TOKEN_INVALID", "bad"); }, () => { throw new Error("must not be opened"); }));
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("TOKEN_INVALID");
  });

  it("spends a budget of its own", async () => {
    const deps = setup(viaKey, openRatesDb(tmpRatesFile()), { API_RATES_RATE_LIMIT_PER_MIN: "2", API_RATE_LIMIT_PER_MIN: "1" });
    expect((await handleApiRates(get("/api/v1/rates"), deps)).status).toBe(200);
    expect((await handleApiRates(get("/api/v1/rates"), deps)).status).toBe(200);
    const third = await handleApiRates(get("/api/v1/rates"), deps);
    expect(third.status).toBe(429);
    expect(deps.limiter!.take("api:key:k1", 1).ok).toBe(true);
  });
});

describe("GET /api/v1/rates/{source}", () => {
  it("mirrors boi.xml: unit 100, no name", async () => {
    const rates = openRatesDb(tmpRatesFile());
    saveSnapshot(rates, "boi", boiFile, 5, new Date("2026-12-11T17:20:01Z"));
    const res = await handleApiRatesSource(get("/api/v1/rates/boi"), "boi", setup(viaKey, rates));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      source: "boi", base: "ILS", direction: "base_per_unit", last_update: "2026-12-11", fetched_at: "2026-12-11T17:20:01.000Z", stale: false, error: null,
      rates: [{ code: "JPY", name: null, unit: 100, rate: 2.0657 }],
    });
  });

  it("serves the old rows with the error after a failed run", async () => {
    const rates = openRatesDb(tmpRatesFile());
    saveSnapshot(rates, "fixer", fixerFile, 5, T0);
    markRateFailed(rates, "fixer", "HTTP 502", 3, T0);
    const body = await (await handleApiRatesSource(get("/api/v1/rates/fixer"), "fixer", setup(viaKey, rates))).json();
    expect(body.error).toBe("HTTP 502");
    expect(body.rates).toHaveLength(2);
  });

  it("answers 503 RATES_NOT_LOADED for a source never loaded", async () => {
    const res = await handleApiRatesSource(get("/api/v1/rates/oxr"), "oxr", setup(viaKey));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("RATES_NOT_LOADED");
  });

  it("names the last failure in the 503 of a source that never loaded", async () => {
    const rates = openRatesDb(tmpRatesFile());
    markRateFailed(rates, "oxr", "HTTP 404", 3, T0);
    const body = await (await handleApiRatesSource(get("/api/v1/rates/oxr"), "oxr", setup(viaKey, rates))).json();
    expect(body).toMatchObject({ error: "RATES_NOT_LOADED", last_error: "HTTP 404" });
  });

  it("answers 404 UNKNOWN_SOURCE for an id that is not a source", async () => {
    const res = await handleApiRatesSource(get("/api/v1/rates/nope"), "nope", setup(viaKey));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("UNKNOWN_SOURCE");
  });
});
