import { describe, expect, it } from "vitest";
import { isoToIsraelWall } from "@/lib/israel-time";
import { parseRatesXml } from "@/lib/rates/parse";
import { RATE_SOURCES } from "@/lib/rates/sources";
import { ratesXml } from "@/lib/rates/xml";
import { currencyXml, exchangeXml, rows } from "./rates-fixtures";

const NOW = new Date("2026-12-11T17:01:00Z");
const roundTrip = (id: "boi" | "fixer" | "coinmarket", xml: string) => {
  const p = parseRatesXml(RATE_SOURCES[id], xml, NOW);
  return ratesXml(RATE_SOURCES[id], p.lastUpdate, p.rows);
};

describe("isoToIsraelWall", () => {
  it("prints the Israeli wall clock on both sides of DST", () => {
    expect(isoToIsraelWall("2026-12-11T17:00:02Z")).toBe("2026-12-11 19:00:02");
    expect(isoToIsraelWall("2026-07-01T16:00:02Z")).toBe("2026-07-01 19:00:02");
  });
});

describe("ratesXml writes currency's own format", () => {
  it("reproduces an EXCHANGE file byte for byte: exponent rates, &amp; in names", () => {
    const xml = exchangeXml("2026-12-11 19:00:03", [
      { code: "BTC", name: "Bit &amp; Coin", rate: "46709.768192097" },
      { code: "TINY", name: "Tiny", rate: "3.1981478024968E-6" },
      { code: "DUP", name: "First", rate: "2" },
      { code: "DUP", name: "Second", rate: "3" },
      ...rows(96),
    ]);
    expect(roundTrip("coinmarket", xml)).toBe(xml);
  });

  it("reproduces boi.xml byte for byte: CRLF, no NAME, unit 100, the rate date", () => {
    const xml = currencyXml("2026-12-11", [{ code: "USD", rate: "3.326" }, { code: "JPY", unit: 100, rate: "2.0657" }, ...rows(10)]);
    expect(roundTrip("boi", xml)).toBe(xml);
  });

  it("falls back to the stored number when a snapshot predates the kept text", () => {
    const out = ratesXml(RATE_SOURCES.fixer, "2026-12-11T17:00:02Z", [{ code: "AED", name: "UAE Dirham", unit: 1, rate: 1.105206 }]);
    expect(out).toContain("<LAST_UPDATE>2026-12-11 19:00:02</LAST_UPDATE>");
    expect(out).toContain("\t\t<RATE>1.105206</RATE>\n");
  });
});
