// Synthetic registry fixtures for the registries tests. Every value here is invented;
// nothing is copied from a real download.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import type { Http } from "@/lib/registries/fetch";
import type { SourceId } from "@/lib/registries/db";
import type { SourceDef } from "@/lib/registries/sources/types";
import { BOI_API, BOI_LISTING_URL } from "@/lib/registries/sources/boi";
import { NBCTF_DATASET, WMD_DATASET, datasetIndexUrl, type FtmEntity } from "@/lib/registries/sources/opensanctions";
import { COMPANIES_PAGE, COMPANIES_RESOURCE_URL, companiesPageUrl } from "@/lib/registries/sources/companies";

export const tmpRegistriesFile = () => path.join(mkdtempSync(path.join(tmpdir(), "makor-reg-")), "registries.sqlite3");

export const jsonResponse = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
export const zipResponse = (bytes: Uint8Array) => new Response(bytes as BodyInit, { headers: { "content-type": "application/zip" } });

/** A fake network: every URL a test expects maps to a response; anything else is a test bug. */
export const httpOf = (routes: Record<string, () => Response>): Http => async (url) => {
  const route = routes[url];
  if (!route) throw new Error(`unexpected fetch ${url}`);
  return route();
};

/** Hebrew letters to Windows-1255 (U+05D0..U+05EA → 0xE0..0xFA); everything else must be ASCII. */
export function cp1255(text: string): Uint8Array {
  return Uint8Array.from([...text].map((ch) => {
    const c = ch.codePointAt(0)!;
    if (c >= 0x05d0 && c <= 0x05ea) return c - 0x05d0 + 0xe0;
    if (c > 0x7f) throw new Error(`cp1255 fixture: unsupported ${ch}`);
    return c;
  }));
}

// header: 00,<name>,<code>,<YYMMDD>,<seq>,<line count incl. header>,<checksum>
export const ACCOUNTS_TXT = [
  "00,WH253T01.PRN,WH ,260910,09749,000003,12345678",
  "0111148000001234562024010120270101",
  "0110001000000000992025050520260505      ",
].join("\r\n") + "\r\n";

export const SEVERE_TXT = [
  "00,WU253T01.PRN,WU ,260910,09749,000003,",
  "01 212 510000003 01/05/2028 דוגמה סחר בעמ",
  "01 212 200000008 13/11/2026  עמותה   ",
].join("\r\n") + "\r\n";

export const boiRoutes = (): Record<string, () => Response> => ({
  [BOI_LISTING_URL]: () => jsonResponse({ topFilesInfo: [{ fileName: "WHPRSM02" }, { fileName: "WXPRSM02" }], buttomFilesInfo: [{ fileName: "WTHMUR02" }] }),
  [`${BOI_API}/DownloadFiles/WHPRSM02`]: () => zipResponse(zipSync({ "WHPRSM02.TXT": strToU8(ACCOUNTS_TXT) })),
  [`${BOI_API}/DownloadFiles/WTHMUR02`]: () => zipResponse(zipSync({ "PVKHMIN2.PRN": cp1255(SEVERE_TXT) })),
});

type Props = Record<string, string[]>;
const entity = (id: string, schema: string, properties: Props, target = schema !== "Sanction"): FtmEntity => ({ id, schema, target, properties });
const sanction = (id: string, entityId: string, properties: Props): FtmEntity => entity(id, "Sanction", { entity: [entityId], ...properties });

/** The terror lists' dataset: two designated people (one cancelled), one organisation, and a linked person with no designation of their own. */
export const NBCTF_ENTITIES: FtmEntity[] = [
  entity("p1", "Person", { name: ["JOHN EXAMPLE", "ג'ון דוגמה"], idNumber: ['ת"ז: 123456782', "A1234567"], birthDate: ["1970-02-01"], nationality: ["ps"] }),
  sanction("s1", "p1", { startDate: ["2026-09-10"], program: ["הכרזה לדוגמה"] }),
  entity("p2", "Person", { name: ["مثال", "OMAR SAMPLE"] }, false),
  sanction("s2", "p2", { startDate: ["2019-05-01"], endDate: ["2020-01-01"], program: ["הכרזה ישנה"] }),
  entity("o7", "Organization", { name: ["קרן דוגמה", "EXAMPLE FUND"], alias: ["הקרן", "EXAMPLE-FUND LTD"], registrationNumber: ["510000003"], country: ["gb"] }),
  sanction("s3", "o7", { startDate: ["2026-06-01", "2026-03-25"], program: ["הכרזה"] }),
  entity("p9", "Person", { name: ["LINKED EXAMPLE"], idNumber: ["300000007"] }, false),
  entity("l1", "UnknownLink", { subject: ["p9"], object: ["o7"], role: ["Key operative"] }, false),
];

/** The WMD dataset: Latin names only, a passport number, a year-only birth date. */
export const WMD_ENTITIES: FtmEntity[] = [
  entity("w1", "Person", { name: ["KIM EXAMPLE"], alias: ["KIM E."], passportNumber: ["400000006"], birthDate: ["1965"], country: ["kp"] }),
  sanction("w1s", "w1", { startDate: ["2018-07-12"] }),
  entity("w2", "Organization", { name: ["EXAMPLE TRADING CO"], country: ["kp"] }),
  sanction("w2s", "w2", { startDate: ["2018-07-12"] }),
];

export const entitiesUrl = (dataset: string) => `https://data.opensanctions.org/artifacts/${dataset}/20260702201147-tst/entities.ftm.json`;
export const ftmResponse = (entities: FtmEntity[]) =>
  new Response(entities.map((e) => JSON.stringify(e)).join("\n") + "\n", { headers: { "content-type": "application/json+ftm" } });

/** One dataset as OpenSanctions serves it: the latest index, pointing at that build's entities file. */
export const datasetRoutes = (dataset: string, entities: FtmEntity[], lastChange = "2026-07-02T20:11:47"): Record<string, () => Response> => ({
  [datasetIndexUrl(dataset)]: () => jsonResponse({ last_change: lastChange, resources: [{ name: "names.txt", url: "x" }, { name: "entities.ftm.json", url: entitiesUrl(dataset) }] }),
  [entitiesUrl(dataset)]: () => ftmResponse(entities),
});

export const designationRoutes = (): Record<string, () => Response> => ({
  ...datasetRoutes(NBCTF_DATASET, NBCTF_ENTITIES),
  ...datasetRoutes(WMD_DATASET, WMD_ENTITIES, "2026-11-13T07:59:43"),
});

/** A datastore record as data.gov.il returns it: Hebrew keys, numbers as numbers, blanks as "" or null. */
export const companyRecord = (number: number | null, nameHe: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  _id: number, "מספר חברה": number, "שם חברה": nameHe, "שם באנגלית": "", "סוג תאגיד": "ישראלית חברה פרטית", "סטטוס חברה": "פעילה",
  "תאור חברה": "", "מפרה": "", "תאריך התאגדות": "13/09/1996", "שם עיר": "תל אביב - יפו", "שם רחוב": "", "מספר בית": "", "מיקוד": null, ...extra,
});

export const COMPANY_RECORDS = [
  companyRecord(510000003, "דוגמה בע~מ", { "שם באנגלית": "EXAMPLE LTD", "מפרה": "מפרה", "שם רחוב": "הדוגמה", "מספר בית": "5", "מיקוד": 6100000 }),
  companyRecord(510000011, "מסחר ישיר בע~מ", { "סטטוס חברה": "מחוקה" }),
  companyRecord(510000029, "שירותי ענן בע~מ"),
];

/** Paged datastore responses over `records`; `total` defaults to the true count. */
export function companiesRoutes(records = COMPANY_RECORDS, pageSize = COMPANIES_PAGE, total = records.length): Record<string, () => Response> {
  const routes: Record<string, () => Response> = {
    [COMPANIES_RESOURCE_URL]: () => jsonResponse({ success: true, result: { last_modified: "2026-09-12T01:14:40.573725" } }),
  };
  for (let offset = 0; offset <= records.length; offset += pageSize) {
    routes[companiesPageUrl(pageSize, offset)] = () => jsonResponse({ success: true, result: { total, records: records.slice(offset, offset + pageSize) } });
  }
  return routes;
}

/** Every real source's URL answered from the synthetic fixtures. */
export const fixtureHttp = (): Http => httpOf({ ...boiRoutes(), ...designationRoutes(), ...companiesRoutes() });

/** A fake source with one table named after its id holding `value`; `gate` holds the load open. */
export const tableSource = (id: SourceId, value: string, gate?: Promise<void>): SourceDef => ({
  id, tables: [id],
  async load(db) {
    await gate;
    db.exec(`create table ${id}_new (v text)`);
    db.prepare(`insert into ${id}_new values (?)`).run(value);
    return { rowCount: 1, dataDate: "2026-09-10" };
  },
});

export const failingSource = (id: SourceId, message: string): SourceDef => ({
  id, tables: [id],
  async load(db) {
    db.exec(`create table ${id}_new (v text)`);
    throw new Error(message);
  },
});
