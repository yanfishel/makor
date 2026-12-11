import { describe, expect, it } from "vitest";
import { israelWallToIso } from "@/lib/israel-time";
import { parseRatesXml } from "@/lib/rates/parse";
import { RATE_SOURCE_IDS, RATE_SOURCES, defaultUrl } from "@/lib/rates/sources";
import { currencyXml, exchangeXml, rows } from "./rates-fixtures";

const fixer = RATE_SOURCES.fixer;
const boi = RATE_SOURCES.boi;

describe("rate sources", () => {
  it("lists the five sources in order with currency's URLs", () => {
    expect(RATE_SOURCE_IDS).toEqual(["boi", "fixer", "oxr", "frankfurter", "coinmarket"]);
    expect(defaultUrl("oxr", "https://rates.example/data/")).toBe("https://rates.example/data/oxr.xml");
    expect(defaultUrl("oxr", null)).toBe("");
  });
  it("names the direction and base of each source", () => {
    expect([boi.direction, boi.base]).toEqual(["base_per_unit", "ILS"]);
    expect([fixer.direction, fixer.base]).toEqual(["units_per_base", "ILS"]);
    expect([RATE_SOURCES.coinmarket.direction, RATE_SOURCES.coinmarket.base]).toEqual(["base_per_unit", "USD"]);
  });
});

describe("israelWallToIso", () => {
  it("converts Israeli wall time on both sides of DST", () => {
    expect(israelWallToIso(2026, 12, 11, 19, 0, 2)).toBe("2026-12-11T17:00:02Z");
    expect(israelWallToIso(2026, 7, 1, 19, 0, 2)).toBe("2026-07-01T16:00:02Z");
  });
});

describe("parseRatesXml", () => {
  it("keeps UNIT from the row and never divides the rate", () => {
    const p = parseRatesXml(boi, currencyXml("2026-12-11", [{ code: "JPY", unit: 100, rate: "2.0657" }, ...rows(10)]));
    expect(p.rows[0]).toEqual({ code: "JPY", name: null, unit: 100, rate: 2.0657, rateText: "2.0657" });
    expect(p.rows).toHaveLength(11);
    expect(p.lastUpdate).toBe("2026-12-11");
  });

  it("converts LAST_UPDATE from Israeli time on both sides of DST", () => {
    expect(parseRatesXml(fixer, exchangeXml("2026-12-11 19:00:02", rows(100))).lastUpdate).toBe("2026-12-11T17:00:02Z");
    expect(parseRatesXml(fixer, exchangeXml("2026-07-01 19:00:02", rows(100))).lastUpdate).toBe("2026-07-01T16:00:02Z");
  });

  it("decodes &amp; in names, parses exponent floats, keeps duplicate codes in file order", () => {
    const p = parseRatesXml(RATE_SOURCES.coinmarket, exchangeXml("2026-12-11 19:00:03", [
      { code: "AAA", name: "Alpha &amp; Beta", rate: "1.23E-5" },
      { code: "DUP", name: "First", rate: "2" },
      { code: "DUP", name: "Second", rate: "3" },
      ...rows(97),
    ]));
    expect(p.rows.slice(0, 3)).toEqual([
      { code: "AAA", name: "Alpha & Beta", unit: 1, rate: 0.0000123, rateText: "1.23E-5" },
      { code: "DUP", name: "First", unit: 1, rate: 2, rateText: "2" },
      { code: "DUP", name: "Second", unit: 1, rate: 3, rateText: "3" },
    ]);
  });

  it("trims an empty NAME to null", () => {
    const p = parseRatesXml(fixer, exchangeXml("2026-12-11 19:00:02", [{ code: "AAA", name: "  ", rate: 1 }, ...rows(99)]));
    expect(p.rows[0].name).toBeNull();
  });

  const good = (r = rows(100)) => exchangeXml("2026-12-11 19:00:02", r);
  it.each([
    ["an HTML page", "<!DOCTYPE html><html><body>Error</body></html>"],
    ["an empty body", ""],
    ["a truncated file", good().slice(0, 300)],
    ["too few rows", good(rows(99))],
    ["a zero rate", good([{ code: "AAA", rate: "0" }, ...rows(99)])],
    ["a rate that is not a number", good([{ code: "AAA", rate: "n/a" }, ...rows(99)])],
    ["a non-integer unit", good([{ code: "AAA", unit: "1.5", rate: 1 }, ...rows(99)])],
    ["an empty code", good([{ code: " ", rate: 1 }, ...rows(99)])],
    ["a hexadecimal rate", good([{ code: "AAA", rate: "0x1A" }, ...rows(99)])],
    ["a binary rate", good([{ code: "AAA", rate: "0b101" }, ...rows(99)])],
    ["a rate with a sign", good([{ code: "AAA", rate: "+3.5" }, ...rows(99)])],
    ["a day that does not exist", exchangeXml("2026-02-31 19:00:02", rows(100))],
    ["an hour past 23", exchangeXml("2026-12-11 24:00:00", rows(100))],
    ["a minute past 59", exchangeXml("2026-12-11 19:60:00", rows(100))],
    ["a missing LAST_UPDATE", exchangeXml(null, rows(100))],
    ["a malformed LAST_UPDATE", exchangeXml("2026-12-11", rows(100))],
    ["the wrong row element", exchangeXml("2026-12-11 19:00:02", rows(100), "CURRENCY")],
  ])("refuses %s", (_, xml) => {
    expect(() => parseRatesXml(fixer, xml)).toThrow();
  });

  it("refuses a rate date that does not exist in boi.xml", () => {
    expect(() => parseRatesXml(boi, currencyXml("2026-13-01", rows(10)))).toThrow();
  });

  it("still takes decimals and exponents as currency prints them", () => {
    const p = parseRatesXml(fixer, good([{ code: "AAA", rate: "1.5E-7" }, { code: "BBB", rate: "12" }, { code: "CCC", rate: ".5" }, ...rows(97)]));
    expect(p.rows.slice(0, 3).map((r) => r.rate)).toEqual([1.5e-7, 12, 0.5]);
  });

  it("refuses a datetime LAST_UPDATE in boi.xml", () => {
    expect(() => parseRatesXml(boi, currencyXml("2026-12-11 19:00:02", rows(10)))).toThrow();
  });
});

describe("LAST_UPDATE in the October fall-back hour", () => {
  // 2026-10-25: Israel's clock reads 01:00–01:59 twice, first as IDT (UTC+3), then as IST (UTC+2).
  const stamp = (t: string, now: string) => parseRatesXml(fixer, exchangeXml(t, rows(100)), new Date(now)).lastUpdate;
  it("takes the first 01:30 while the fetch happens in the first hour", () => {
    expect(stamp("2026-10-25 01:30:00", "2026-10-24T22:35:00Z")).toBe("2026-10-24T22:30:00Z");
  });
  it("takes the second 01:30 once the fetch happens in the second hour", () => {
    expect(stamp("2026-10-25 01:30:00", "2026-10-24T23:35:00Z")).toBe("2026-10-24T23:30:00Z");
  });
  it("leaves an unambiguous time alone", () => {
    expect(stamp("2026-10-25 03:00:00", "2026-10-25T01:05:00Z")).toBe("2026-10-25T01:00:00Z");
  });
});

describe("error messages", () => {
  it("never echo more than a short piece of the file", () => {
    let message = "";
    try { parseRatesXml(fixer, exchangeXml("x".repeat(100_000), rows(100))); } catch (e) { message = (e as Error).message; }
    expect(message).not.toBe("");
    expect(message.length).toBeLessThan(120);
  });
});
