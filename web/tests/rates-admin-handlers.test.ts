import { afterEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Principal } from "@/lib/auth";
import { getConfig } from "@/lib/config";
import { openDb } from "@/lib/db";
import { getRateSource, openRatesDb, saveSnapshot, type RatesDb } from "@/lib/rates/db";
import { handleAdminRateSettings, handleAdminRates, handleAdminRatesRefresh, type RatesAdminDeps } from "@/lib/rates-handlers";
import type { RateSourceId } from "@/lib/rates/sources";
import { ensureUser } from "@/lib/users";
import { BASE_URL, exchangeXml, fakeHttp, rows, tmpRatesFile, xmlResponse } from "./rates-fixtures";

const T0 = new Date("2026-12-11T17:00:30Z");
const masterKey = randomBytes(32);
const admin: Principal = { userId: "user_admin", apiKeyId: null, clientId: null, via: "session" };
const plain: Principal = { userId: "user_plain", apiKeyId: null, clientId: null, via: "session" };
const adminKey: Principal = { userId: "user_admin", apiKeyId: "k1", clientId: null, via: "api" };

afterEach(() => vi.restoreAllMocks());

function setup(principal: Principal, opts: { rates?: RatesDb; http?: RatesAdminDeps["http"]; env?: Record<string, string> } = {}) {
  const db = openDb(path.join(mkdtempSync(path.join(tmpdir(), "makor-rates-a-")), "t.sqlite3"));
  ensureUser(db, "user_admin", T0); // the first user is the admin
  ensureUser(db, "user_plain", T0);
  const rates = opts.rates ?? openRatesDb(tmpRatesFile(), { baseUrl: BASE_URL });
  const rearm = vi.fn<(id: RateSourceId) => void>();
  const deps: RatesAdminDeps = {
    db, masterKey, now: () => T0, principal: async () => principal,
    config: getConfig({ AUTH_MODE: "none", DATA_DIR: "/x", ...opts.env }),
    ratesDb: () => rates, http: opts.http ?? fakeHttp(() => xmlResponse(exchangeXml("2026-12-11 19:00:02", rows(100)))), rearm,
  };
  return { deps, rates, rearm };
}
const req = (method: string, body?: unknown) => new Request("http://localhost/api/admin/rates", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

describe("admin rates routes", () => {
  it("refuse a non-admin session and an API key", async () => {
    expect((await handleAdminRates(req("GET"), setup(plain).deps)).status).toBe(403);
    expect((await handleAdminRates(req("GET"), setup(adminKey).deps)).status).toBe(403);
    expect((await handleAdminRateSettings(req("PATCH", { enabled: false }), "fixer", setup(plain).deps)).status).toBe(403);
    expect((await handleAdminRatesRefresh(req("POST", {}), setup(plain).deps)).status).toBe(403);
  });

  it("GET lists every source with its schedule preview and whether the timers run", async () => {
    const body = await (await handleAdminRates(req("GET"), setup(admin, { env: { MAKOR_RATES_SCHEDULE: "on" } }).deps)).json();
    expect(body.schedule).toBe(true);
    expect(body.sources).toHaveLength(5);
    expect(body.sources[1]).toMatchObject({ id: "fixer", enabled: true, cron: "1-59/5 * * * *", running: false, runsPerMonth: 8928, nextRuns: ["2026-12-11T17:01:00.000Z", "2026-12-11T17:06:00.000Z", "2026-12-11T17:11:00.000Z"] });
  });

  it("GET says which base URL the server has, or that it has none", async () => {
    expect((await (await handleAdminRates(req("GET"), setup(admin, { env: { MAKOR_RATES_BASE_URL: "https://rates.example/data" } }).deps)).json()).baseUrl).toBe("https://rates.example/data/");
    expect((await (await handleAdminRates(req("GET"), setup(admin).deps)).json()).baseUrl).toBeNull();
  });

  it("PATCH a valid mask saves it, re-arms the source and answers the preview", async () => {
    const { deps, rates, rearm } = setup(admin);
    const res = await handleAdminRateSettings(req("PATCH", { cron: "*/10 * * * *" }), "fixer", deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: "fixer", cron: "*/10 * * * *", runsPerMonth: 4464 });
    expect(getRateSource(rates, "fixer").cron).toBe("*/10 * * * *");
    expect(rearm).toHaveBeenCalledExactlyOnceWith("fixer");
  });

  it("PATCH refuses an invalid mask and saves nothing", async () => {
    const { deps, rates, rearm } = setup(admin);
    const res = await handleAdminRateSettings(req("PATCH", { cron: "@hourly", enabled: false }), "fixer", deps);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("INVALID_CRON");
    expect(getRateSource(rates, "fixer")).toMatchObject({ cron: "1-59/5 * * * *", enabled: true });
    expect(rearm).not.toHaveBeenCalled();
  });

  it.each([["ftp://h/fixer.xml"], ["not a url"], [""]])("PATCH refuses the URL %j", async (url) => {
    const res = await handleAdminRateSettings(req("PATCH", { url }), "fixer", setup(admin).deps);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("INVALID_URL");
  });

  it.each([[null], [[]], [{ enabled: "yes" }], [{ cron: 5 }], [{}]])("PATCH refuses the body %j", async (body) => {
    const res = await handleAdminRateSettings(req("PATCH", body), "fixer", setup(admin).deps);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("INVALID_BODY");
  });

  it("PATCH an unknown source is 404", async () => {
    expect((await handleAdminRateSettings(req("PATCH", { enabled: false }), "nope", setup(admin).deps)).status).toBe(404);
  });

  it("GET gives each source its default address, so the dialog can offer to go back to it", async () => {
    const { deps, rates } = setup(admin, { env: { MAKOR_RATES_BASE_URL: "https://rates.example/data/" } });
    await handleAdminRateSettings(req("PATCH", { url: "https://mirror.example/fixer.xml" }), "fixer", deps);
    const body = await (await handleAdminRates(req("GET"), deps)).json();
    expect(body.sources[1]).toMatchObject({ url: "https://mirror.example/fixer.xml", defaultUrl: "https://rates.example/data/fixer.xml" });
    void rates;
  });

  it("PATCH url null goes back to the default address", async () => {
    const { deps } = setup(admin);
    await handleAdminRateSettings(req("PATCH", { url: "https://mirror.example/fixer.xml" }), "fixer", deps);
    const res = await handleAdminRateSettings(req("PATCH", { url: null }), "fixer", deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ url: "https://rates.example/data/fixer.xml", defaultUrl: "https://rates.example/data/fixer.xml" });
  });

  it("PATCH a new URL resets the baseline and keeps lastUpdate", async () => {
    const rates = openRatesDb(tmpRatesFile(), { baseUrl: BASE_URL });
    saveSnapshot(rates, "fixer", { lastUpdate: "2026-12-11T17:00:02Z", rows: [{ code: "A", name: null, unit: 1, rate: 1 }] }, 1, T0);
    const body = await (await handleAdminRateSettings(req("PATCH", { url: "https://mirror.example/fixer.xml" }), "fixer", setup(admin, { rates }).deps)).json();
    expect(body).toMatchObject({ url: "https://mirror.example/fixer.xml", lastUpdate: "2026-12-11T17:00:02Z", baselineReset: true });
  });

  it("refresh of one source starts it, and a second while it runs is 409", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const http = fakeHttp(async () => { await gate; return xmlResponse(exchangeXml("2026-12-11 19:00:02", rows(100))); });
    const { deps, rates } = setup(admin, { http });
    const first = await handleAdminRatesRefresh(req("POST", { source: "fixer" }), deps);
    expect(first.status).toBe(202);
    expect(await first.json()).toEqual({ started: ["fixer"] });
    const second = await handleAdminRatesRefresh(req("POST", { source: "fixer" }), deps);
    expect(second.status).toBe(409);
    expect((await second.json()).error).toBe("RATES_REFRESH_RUNNING");
    // Refresh all skips the running one.
    const all = await handleAdminRatesRefresh(req("POST", {}), deps);
    expect((await all.json()).started).toEqual(["boi", "oxr", "frankfurter", "coinmarket"]);
    release();
    await vi.waitFor(() => expect(getRateSource(rates, "fixer").status).toBe("ok"));
    await vi.waitFor(() => expect((deps.http as unknown as { calls: string[] }).calls).toHaveLength(5));
  });

  it("refresh of an unknown source is 404", async () => {
    expect((await handleAdminRatesRefresh(req("POST", { source: "nope" }), setup(admin).deps)).status).toBe(404);
  });
});
