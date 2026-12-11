import { describe, expect, it, vi } from "vitest";
import Database from "better-sqlite3";
import { getRateSource, getRates, getStoredRows, listRateSources, markRateFailed, openRatesDb, saveSnapshot, updateRateSettings } from "@/lib/rates/db";
import { RATE_SOURCE_IDS } from "@/lib/rates/sources";
import { BASE_URL, tmpRatesFile } from "./rates-fixtures";

const T0 = new Date("2026-12-11T17:01:00Z");
const T1 = new Date("2026-12-11T17:06:00Z");
const snap = (n: number, lastUpdate = "2026-12-11T17:00:02Z") => ({
  lastUpdate,
  rows: [{ code: "DUP", name: "First", unit: 1, rate: 2 }, { code: "DUP", name: "Second", unit: 1, rate: 3 }, ...Array.from({ length: n - 2 }, (_, i) => ({ code: `C${i}`, name: null, unit: 100, rate: i + 1 }))],
});

describe("rates db", () => {
  it("lists five defaults in order on an empty file", () => {
    const db = openRatesDb(tmpRatesFile(), { baseUrl: BASE_URL });
    const all = listRateSources(db);
    expect(all.map((s) => s.id)).toEqual([...RATE_SOURCE_IDS]);
    expect(all[1]).toMatchObject({ id: "fixer", enabled: true, cron: "1-59/5 * * * *", url: "https://rates.example/data/fixer.xml", status: "never", lastUpdate: null, fetchedAt: null, rowCount: null });
  });

  it("stores a snapshot in file order with duplicates", () => {
    const db = openRatesDb(tmpRatesFile(), { baseUrl: BASE_URL });
    saveSnapshot(db, "fixer", snap(5), 42, T0);
    expect(getRates(db, "fixer").map((r) => [r.code, r.name])).toEqual([["DUP", "First"], ["DUP", "Second"], ["C0", null], ["C1", null], ["C2", null]]);
    expect(getRates(db, "fixer")[2]).toEqual({ code: "C0", name: null, unit: 100, rate: 1 });
    expect(getRateSource(db, "fixer")).toMatchObject({ status: "ok", lastUpdate: "2026-12-11T17:00:02Z", fetchedAt: T0.toISOString(), rowCount: 5, durationMs: 42, error: null });
  });

  it("replaces every row on the next snapshot", () => {
    const db = openRatesDb(tmpRatesFile(), { baseUrl: BASE_URL });
    saveSnapshot(db, "fixer", snap(5), 1, T0);
    saveSnapshot(db, "fixer", snap(3, "2026-12-11T17:05:02Z"), 1, T1);
    expect(getRates(db, "fixer")).toHaveLength(3);
    expect(getRateSource(db, "fixer").rowCount).toBe(3);
  });

  it("keeps rows, fetchedAt and lastUpdate on a failure", () => {
    const db = openRatesDb(tmpRatesFile(), { baseUrl: BASE_URL });
    saveSnapshot(db, "fixer", snap(5), 1, T0);
    markRateFailed(db, "fixer", "HTTP 404", 7, T1);
    expect(getRates(db, "fixer")).toHaveLength(5);
    expect(getRateSource(db, "fixer")).toMatchObject({ status: "error", error: "HTTP 404", errorAt: T1.toISOString(), durationMs: 7, fetchedAt: T0.toISOString(), lastUpdate: "2026-12-11T17:00:02Z" });
  });

  it("clears the error on the next good snapshot", () => {
    const db = openRatesDb(tmpRatesFile(), { baseUrl: BASE_URL });
    markRateFailed(db, "oxr", "HTTP 500", 7, T0);
    saveSnapshot(db, "oxr", snap(3), 1, T1);
    expect(getRateSource(db, "oxr")).toMatchObject({ status: "ok", error: null, errorAt: null });
  });

  it("resets the comparison baseline when the URL changes, and only then; lastUpdate keeps describing the rows", () => {
    const db = openRatesDb(tmpRatesFile(), { baseUrl: BASE_URL });
    saveSnapshot(db, "fixer", snap(3), 1, T0);
    updateRateSettings(db, "fixer", { url: "https://rates.example/data/fixer.xml", cron: "*/10 * * * *" });
    expect(getRateSource(db, "fixer")).toMatchObject({ lastUpdate: "2026-12-11T17:00:02Z", cron: "*/10 * * * *", baselineReset: false });
    const s = updateRateSettings(db, "fixer", { url: "https://mirror.example/fixer.xml" });
    expect(s).toMatchObject({ lastUpdate: "2026-12-11T17:00:02Z", baselineReset: true, url: "https://mirror.example/fixer.xml", fetchedAt: T0.toISOString(), rowCount: 3 });
    expect(getRates(db, "fixer")).toHaveLength(3);
    saveSnapshot(db, "fixer", snap(3), 1, T1);
    expect(getRateSource(db, "fixer").baselineReset).toBe(false);
  });

  it("has no default address without a base URL, and a saved one still wins", () => {
    const db = openRatesDb(tmpRatesFile());
    expect(getRateSource(db, "fixer").url).toBe("");
    expect(updateRateSettings(db, "fixer", { url: "https://mirror.example/fixer.xml" }).url).toBe("https://mirror.example/fixer.xml");
  });

  it("reads the base URL through another copy of the module, as Next dev loads one per route", async () => {
    const first = await import("@/lib/rates/db");
    vi.resetModules();
    const second = await import("@/lib/rates/db");
    expect(second).not.toBe(first);
    const db = first.openRatesDb(tmpRatesFile(), { baseUrl: BASE_URL });
    expect(second.getRateSource(db, "fixer").url).toBe("https://rates.example/data/fixer.xml");
    expect(second.listRateSources(db)[0].url).toBe("https://rates.example/data/boi.xml");
  });

  it("url null drops the saved address and falls back to the default; the baseline resets only if the address changes", () => {
    const db = openRatesDb(tmpRatesFile(), { baseUrl: BASE_URL });
    saveSnapshot(db, "fixer", snap(3), 1, T0);
    updateRateSettings(db, "fixer", { url: "https://mirror.example/fixer.xml" });
    saveSnapshot(db, "fixer", snap(3), 1, T0);
    expect(updateRateSettings(db, "fixer", { url: null })).toMatchObject({ url: "https://rates.example/data/fixer.xml", baselineReset: true });
    saveSnapshot(db, "fixer", snap(3), 1, T0);
    expect(updateRateSettings(db, "fixer", { url: null })).toMatchObject({ url: "https://rates.example/data/fixer.xml", baselineReset: false });
  });

  it("keeps the rate text for the XML, and the API rows stay without it", () => {
    const db = openRatesDb(tmpRatesFile(), { baseUrl: BASE_URL });
    saveSnapshot(db, "fixer", { lastUpdate: "2026-12-11T17:00:02Z", rows: [{ code: "AAA", name: null, unit: 1, rate: 6.467984e-6, rateText: "6.467984E-6" }] }, 1, T0);
    expect(getStoredRows(db, "fixer")).toEqual([{ code: "AAA", name: null, unit: 1, rate: 6.467984e-6, rateText: "6.467984E-6" }]);
    expect(getRates(db, "fixer")).toEqual([{ code: "AAA", name: null, unit: 1, rate: 6.467984e-6 }]);
  });

  it("adds the rate text column to a file written before it existed", () => {
    const file = tmpRatesFile();
    const old = new Database(file);
    old.exec("create table rates (source text not null, position integer not null, code text not null, name text, unit integer not null, rate real not null, primary key (source, position))");
    old.prepare("insert into rates values ('fixer', 0, 'AAA', null, 1, 1.5)").run();
    old.close();
    const db = openRatesDb(file, { baseUrl: BASE_URL });
    expect(getStoredRows(db, "fixer")).toEqual([{ code: "AAA", name: null, unit: 1, rate: 1.5, rateText: null }]);
  });

  it("keeps settings across a reopen", () => {
    const file = tmpRatesFile();
    const db = openRatesDb(file, { baseUrl: BASE_URL });
    updateRateSettings(db, "boi", { enabled: false, cron: "30 19 * * *" });
    db.close();
    expect(getRateSource(openRatesDb(file, { baseUrl: BASE_URL }), "boi")).toMatchObject({ enabled: false, cron: "30 19 * * *", url: "https://rates.example/data/boi.xml", status: "never" });
  });
});
