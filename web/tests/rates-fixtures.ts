// Synthetic rate files in currency's two XML shapes. Every value here is invented.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Http } from "@/lib/registries/fetch";

export interface FixtureRow { code: string; name?: string; unit?: number | string; rate: number | string }

/** `fixer.xml` / `oxr.xml` / `frankfurter.xml` / `coinmarket.xml`: tabs and newlines, NAME first. */
export function exchangeXml(lastUpdate: string | null, rows: FixtureRow[], row = "EXCHANGE"): string {
  let s = '<?xml version="1.0" encoding="utf-8" standalone="yes"?>\n<CURRENCIES>\n';
  if (lastUpdate !== null) s += `<LAST_UPDATE>${lastUpdate}</LAST_UPDATE>\n`;
  for (const r of rows) {
    s += `\t<${row}>\n\t\t<NAME>${r.name ?? `Name of ${r.code}`}</NAME>\n\t\t<UNIT>${r.unit ?? 1}</UNIT>\n\t\t<CURRENCYCODE>${r.code}</CURRENCYCODE>\n\t\t<RATE>${r.rate}</RATE>\n\t</${row}>\n`;
  }
  return `${s}</CURRENCIES>`;
}

/** The live `boi.xml` shape: CRLF line ends, no line break after the header, no NAME, UNIT may be 100. */
export function currencyXml(date: string | null, rows: FixtureRow[]): string {
  let s = '<?xml version="1.0" encoding="utf-8" standalone="yes"?><CURRENCIES>';
  if (date !== null) s += `<LAST_UPDATE>${date}</LAST_UPDATE>\r\n`;
  for (const r of rows) s += `<CURRENCY>\r\n\t<CURRENCYCODE>${r.code}</CURRENCYCODE>\r\n\t<UNIT>${r.unit ?? 1}</UNIT>\r\n\t<RATE>${r.rate}</RATE>\r\n</CURRENCY>\r\n`;
  return `${s}</CURRENCIES>`;
}

/** n distinct three-letter codes (QAA, QAB, …) with positive rates. */
export function rows(n: number): FixtureRow[] {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  return Array.from({ length: n }, (_, i) => ({ code: `Q${letters[Math.floor(i / 26) % 26]}${letters[i % 26]}`, rate: (i + 1) / 10 }));
}

/** A synthetic currency data directory: the real one is deployment config (MAKOR_RATES_BASE_URL). */
export const BASE_URL = "https://rates.example/data/";

export const tmpRatesFile = () => path.join(mkdtempSync(path.join(tmpdir(), "makor-rates-")), "rates.sqlite3");

export const xmlResponse = (body: string, contentType = "application/xml") => new Response(body, { headers: { "content-type": contentType } });

/** A fake network answering every URL with `respond()`; `calls` records the URLs asked. */
export function fakeHttp(respond: (url: string) => Response | Promise<Response>): Http & { calls: string[] } {
  const calls: string[] = [];
  const http = (async (url: string) => { calls.push(url); return respond(url); }) as Http & { calls: string[] };
  http.calls = calls;
  return http;
}
