import { afterEach, describe, expect, it, vi } from "vitest";
import { getRateSource, getRates, openRatesDb, saveSnapshot, updateRateSettings } from "@/lib/rates/db";
import { RATES_MAX_BYTES, fetchRatesXml, refreshRateSource, runningRateSources, startRateRefresh } from "@/lib/rates/refresh";
import { BASE_URL, currencyXml, exchangeXml, fakeHttp, rows, tmpRatesFile, xmlResponse } from "./rates-fixtures";

const T0 = new Date("2026-12-11T17:01:00Z");
const T1 = new Date("2026-12-11T17:06:00Z");
const fixerFile = (lastUpdate = "2026-12-11 19:00:02") => exchangeXml(lastUpdate, rows(100));

afterEach(() => vi.restoreAllMocks());
const quiet = () => { vi.spyOn(console, "info").mockImplementation(() => {}); vi.spyOn(console, "error").mockImplementation(() => {}); };

describe("fetchRatesXml", () => {
  it("returns the body of a good answer and sends the honest User-Agent", async () => {
    let ua: string | null = null;
    const body = await fetchRatesXml(async (_url, init) => { ua = new Headers(init?.headers).get("user-agent"); return xmlResponse("<x/>"); }, "https://h/fixer.xml");
    expect(body).toBe("<x/>");
    expect(ua).toBe("Makor rates refresh");
  });
  it.each([
    ["a 404", () => new Response("nope", { status: 404 }), /HTTP 404/],
    ["an HTML page", () => xmlResponse("<html></html>", "text/html; charset=utf-8"), /HTML/],
    ["a body over the cap", () => xmlResponse("x".repeat(RATES_MAX_BYTES + 1)), /larger than/],
  ])("refuses %s without naming the URL", async (_, respond, message) => {
    const err = await fetchRatesXml(async () => respond(), "https://secret.example/fixer.xml?app_id=k").catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(message);
    expect((err as Error).message).not.toContain("secret.example");
  });
});

describe("refreshRateSource", () => {
  it("stores a good file", async () => {
    quiet();
    const db = openRatesDb(tmpRatesFile(), { baseUrl: BASE_URL });
    const http = fakeHttp(() => xmlResponse(fixerFile()));
    expect(await refreshRateSource(db, "fixer", http, () => T0)).toBe(true);
    expect(http.calls).toEqual(["https://rates.example/data/fixer.xml"]);
    expect(getRates(db, "fixer")).toHaveLength(100);
    expect(getRateSource(db, "fixer")).toMatchObject({ status: "ok", lastUpdate: "2026-12-11T17:00:02Z", fetchedAt: T0.toISOString() });
  });

  it("keeps a JPY unit of 100 from boi.xml", async () => {
    quiet();
    const db = openRatesDb(tmpRatesFile(), { baseUrl: BASE_URL });
    await refreshRateSource(db, "boi", fakeHttp(() => xmlResponse(currencyXml("2026-12-11", [{ code: "JPY", unit: 100, rate: "2.0657" }, ...rows(10)]))), () => T0);
    expect(getRates(db, "boi")[0]).toEqual({ code: "JPY", name: null, unit: 100, rate: 2.0657 });
  });

  it.each([
    ["a 404", () => new Response("nope", { status: 404 })],
    ["an HTML page", () => xmlResponse("<html><body>error</body></html>", "text/html")],
    ["an empty body", () => xmlResponse("")],
    ["a truncated body", () => xmlResponse(fixerFile().slice(0, 500))],
    ["a body over the cap", () => xmlResponse("x".repeat(RATES_MAX_BYTES + 1))],
  ])("keeps the old snapshot on %s", async (_, respond) => {
    quiet();
    const db = openRatesDb(tmpRatesFile(), { baseUrl: BASE_URL });
    await refreshRateSource(db, "fixer", fakeHttp(() => xmlResponse(fixerFile())), () => T0);
    expect(await refreshRateSource(db, "fixer", fakeHttp(respond), () => T1)).toBe(false);
    expect(getRates(db, "fixer")).toHaveLength(100);
    const s = getRateSource(db, "fixer");
    expect(s).toMatchObject({ status: "error", fetchedAt: T0.toISOString(), lastUpdate: "2026-12-11T17:00:02Z", errorAt: T1.toISOString() });
    expect(s.error).toBeTruthy();
    expect(s.error).not.toContain("rates.example");
  });

  it("keeps the old snapshot when the network fails", async () => {
    quiet();
    const db = openRatesDb(tmpRatesFile(), { baseUrl: BASE_URL });
    expect(await refreshRateSource(db, "fixer", fakeHttp(() => { throw new TypeError("fetch failed"); }), () => T0)).toBe(false);
    expect(getRateSource(db, "fixer")).toMatchObject({ status: "error", error: "fetch failed", fetchedAt: null });
  });

  it("names the network failure's cause code, never its host", async () => {
    quiet();
    const db = openRatesDb(tmpRatesFile(), { baseUrl: BASE_URL });
    const cause = Object.assign(new Error("getaddrinfo ENOTFOUND rates.example"), { code: "ENOTFOUND" });
    await refreshRateSource(db, "fixer", fakeHttp(() => { throw new TypeError("fetch failed", { cause }); }), () => T0);
    expect(getRateSource(db, "fixer").error).toBe("fetch failed (ENOTFOUND)");
  });

  it("refuses a LAST_UPDATE older than the stored one and accepts the same one", async () => {
    quiet();
    const db = openRatesDb(tmpRatesFile(), { baseUrl: BASE_URL });
    await refreshRateSource(db, "fixer", fakeHttp(() => xmlResponse(fixerFile("2026-12-11 19:05:02"))), () => T0);
    expect(await refreshRateSource(db, "fixer", fakeHttp(() => xmlResponse(fixerFile("2026-12-11 19:00:02"))), () => T1)).toBe(false);
    expect(getRateSource(db, "fixer").error).toMatch(/went back/);
    expect(await refreshRateSource(db, "fixer", fakeHttp(() => xmlResponse(fixerFile("2026-12-11 19:05:02"))), () => T1)).toBe(true);
    expect(getRateSource(db, "fixer").fetchedAt).toBe(T1.toISOString());
  });

  it("accepts an older LAST_UPDATE after the URL changed", async () => {
    quiet();
    const db = openRatesDb(tmpRatesFile(), { baseUrl: BASE_URL });
    saveSnapshot(db, "fixer", { lastUpdate: "2026-12-11T17:05:02Z", rows: [{ code: "A", name: null, unit: 1, rate: 1 }] }, 1, T0);
    updateRateSettings(db, "fixer", { url: "https://mirror.example/fixer.xml" });
    const http = fakeHttp(() => xmlResponse(fixerFile("2026-12-11 19:00:02")));
    expect(await refreshRateSource(db, "fixer", http, () => T1)).toBe(true);
    expect(http.calls).toEqual(["https://mirror.example/fixer.xml"]);
  });
});

describe("startRateRefresh", () => {
  it("runs one source at a time, other sources independently", async () => {
    quiet();
    const db = openRatesDb(tmpRatesFile(), { baseUrl: BASE_URL });
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const http = fakeHttp(async (url) => { if (url.endsWith("fixer.xml")) await gate; return xmlResponse(url.endsWith("fixer.xml") ? fixerFile() : exchangeXml("2026-12-11 19:03:01", rows(100))); });
    const first = startRateRefresh(db, "fixer", http, () => T0);
    expect(first).not.toBeNull();
    expect(startRateRefresh(db, "fixer", http, () => T0)).toBeNull();
    expect(runningRateSources()).toEqual(["fixer"]);
    const other = startRateRefresh(db, "oxr", http, () => T0);
    expect(other).not.toBeNull();
    release();
    expect(await first).toBe(true);
    expect(await other).toBe(true);
    expect(runningRateSources()).toEqual([]);
  });
});

describe("refresh across the October fall-back hour", () => {
  it("accepts 01:00 IST after 01:55 IDT, with no 'went back' error", async () => {
    quiet();
    const db = openRatesDb(tmpRatesFile(), { baseUrl: BASE_URL });
    expect(await refreshRateSource(db, "fixer", fakeHttp(() => xmlResponse(fixerFile("2026-10-25 01:55:02"))), () => new Date("2026-10-24T22:56:00Z"))).toBe(true);
    expect(getRateSource(db, "fixer").lastUpdate).toBe("2026-10-24T22:55:02Z");
    expect(await refreshRateSource(db, "fixer", fakeHttp(() => xmlResponse(fixerFile("2026-10-25 01:00:02"))), () => new Date("2026-10-24T23:01:00Z"))).toBe(true);
    expect(getRateSource(db, "fixer").lastUpdate).toBe("2026-10-24T23:00:02Z");
  });
});

describe("a source with no address", () => {
  it("is not fetched and says why", async () => {
    quiet();
    const db = openRatesDb(tmpRatesFile());
    const http = fakeHttp(() => xmlResponse(fixerFile()));
    expect(await refreshRateSource(db, "fixer", http, () => T0)).toBe(false);
    expect(http.calls).toEqual([]);
    expect(getRateSource(db, "fixer").error).toMatch(/MAKOR_RATES_BASE_URL/);
  });
});
