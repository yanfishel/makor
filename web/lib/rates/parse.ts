import { XMLParser, XMLValidator } from "fast-xml-parser";
import { israelWallToIsoNear } from "@/lib/israel-time";
import type { RateSourceDef } from "@/lib/rates/sources";

export interface RateRow { code: string; name: string | null; unit: number; rate: number }
/** A row as stored: plus the rate exactly as the file printed it (`6.467984E-6`), so the XML can be written back unchanged. */
export interface StoredRow extends RateRow { rateText?: string | null }
export interface ParsedFile {
  /** ISO UTC instant (`2026-12-11T17:00:02Z`) for a datetime source; `YYYY-MM-DD` for boi. */
  lastUpdate: string;
  rows: StoredRow[];
}

const parser = new XMLParser({
  // Text stays text: a number is parsed here, by our rules, never by the library's guess.
  parseTagValue: false,
  trimValues: true,
  ignoreAttributes: true,
  isArray: (name) => name === "EXCHANGE" || name === "CURRENCY",
});

const DATETIME = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** A plain decimal, optionally with an exponent, as PHP prints a float: Number() alone would also take 0x1A and 0b101. */
const DECIMAL = /^(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;

/** Date.UTC rolls 2026-02-31 over into March; a date that does not round-trip is not one. */
function realDate(y: number, mo: number, d: number): boolean {
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

/** A piece of the file quoted in an error: stored, served to every key and logged, so kept short. */
const clip = (v: string) => (v.length > 40 ? `${v.slice(0, 40)}…` : v);

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

function parseLastUpdate(def: RateSourceDef, raw: string, now: Date): string {
  if (def.lastUpdate === "date") {
    const m = DATE.exec(raw);
    if (!m || !realDate(Number(m[1]), Number(m[2]), Number(m[3]))) throw new Error(`LAST_UPDATE is not a date: "${clip(raw)}"`);
    return raw;
  }
  const m = DATETIME.exec(raw);
  const [y, mo, d, h, mi, s] = m ? m.slice(1).map(Number) : [];
  if (!m || !realDate(y, mo, d) || h > 23 || mi > 59 || s > 59) throw new Error(`LAST_UPDATE is not a date and time: "${clip(raw)}"`);
  return israelWallToIsoNear(y, mo, d, h, mi, s, now);
}

/**
 * One of currency's rate files, checked before anything is stored: a file that fails any rule
 * throws, so a broken download never replaces a good snapshot. Rows are kept in file order,
 * duplicate codes included (coinmarket.xml repeats a symbol two coins share). Messages never
 * carry the URL. `now` is about when the file was fetched: it settles a stamp in the autumn hour
 * that Israel's clock reads twice.
 */
export function parseRatesXml(def: RateSourceDef, xml: string, now: Date = new Date()): ParsedFile {
  if (xml.trim() === "") throw new Error("the file is empty");
  // A truncated download fails here: unclosed tags.
  if (XMLValidator.validate(xml) !== true) throw new Error("the file is not well-formed XML");
  const doc = parser.parse(xml) as Record<string, unknown>;
  const root = doc.CURRENCIES as Record<string, unknown> | undefined;
  if (!root || typeof root !== "object") throw new Error("no CURRENCIES root element");
  const lastUpdate = parseLastUpdate(def, text(root.LAST_UPDATE), now);
  const items = root[def.row];
  if (!Array.isArray(items)) throw new Error(`no ${def.row} rows`);

  const rows = items.map((item: Record<string, unknown>, i): StoredRow => {
    const code = text(item.CURRENCYCODE);
    if (code === "" || code.length > 20) throw new Error(`row ${i + 1}: bad CURRENCYCODE "${clip(code)}"`);
    const unitText = text(item.UNIT);
    const unit = /^\d+$/.test(unitText) ? Number(unitText) : NaN;
    if (!(unit > 0)) throw new Error(`row ${i + 1} (${code}): bad UNIT "${clip(unitText)}"`);
    const rateText = text(item.RATE);
    const rate = DECIMAL.test(rateText) ? Number(rateText) : NaN;
    if (!Number.isFinite(rate) || rate <= 0) throw new Error(`row ${i + 1} (${code}): bad RATE "${clip(rateText)}"`);
    const name = def.hasName ? text(item.NAME) || null : null;
    return { code, name, unit, rate, rateText };
  });
  if (rows.length < def.minRows) throw new Error(`only ${rows.length} rows, expected at least ${def.minRows}`);
  return { lastUpdate, rows };
}
