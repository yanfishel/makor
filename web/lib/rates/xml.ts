import { isoToIsraelWall } from "@/lib/israel-time";
import type { StoredRow } from "@/lib/rates/parse";
import type { RateSourceDef } from "@/lib/rates/sources";

const HEADER = '<?xml version="1.0" encoding="utf-8" standalone="yes"?>';

/** currency's escaping (PHP htmlspecialchars, ENT_NOQUOTES | ENT_XML1): &, < and > only. */
const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * A snapshot written back in currency's own file format, byte for byte: boi.xml's CURRENCY rows with
 * CRLF line ends and no line break after the header, the other files' tab-indented EXCHANGE rows with
 * LF. LAST_UPDATE goes back to Israel's wall clock (boi keeps its rate date); a rate is printed as the
 * file printed it, or as the stored number for a snapshot taken before the text was kept.
 */
export function ratesXml(def: RateSourceDef, lastUpdate: string, rows: StoredRow[]): string {
  const stamp = def.lastUpdate === "date" ? lastUpdate : isoToIsraelWall(lastUpdate);
  const rate = (r: StoredRow) => r.rateText ?? String(r.rate);
  if (def.row === "CURRENCY") {
    const nl = "\r\n";
    let s = `${HEADER}<CURRENCIES><LAST_UPDATE>${stamp}</LAST_UPDATE>${nl}`;
    for (const r of rows) s += `<CURRENCY>${nl}\t<CURRENCYCODE>${esc(r.code)}</CURRENCYCODE>${nl}\t<UNIT>${r.unit}</UNIT>${nl}\t<RATE>${rate(r)}</RATE>${nl}</CURRENCY>${nl}`;
    return `${s}</CURRENCIES>`;
  }
  let s = `${HEADER}\n<CURRENCIES>\n<LAST_UPDATE>${stamp}</LAST_UPDATE>\n`;
  for (const r of rows) s += `\t<EXCHANGE>\n\t\t<NAME>${esc(r.name ?? "")}</NAME>\n\t\t<UNIT>${r.unit}</UNIT>\n\t\t<CURRENCYCODE>${esc(r.code)}</CURRENCYCODE>\n\t\t<RATE>${rate(r)}</RATE>\n\t</EXCHANGE>\n`;
  return `${s}</CURRENCIES>`;
}
