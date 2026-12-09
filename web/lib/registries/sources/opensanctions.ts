import { FTS_OPTIONS, indexName, type RegistriesDb, type SourceId } from "@/lib/registries/db";
import { fetchBytes, fetchJson, type Http } from "@/lib/registries/fetch";
import { digitsValue, normalizeName } from "@/lib/registries/normalize";
import type { LoadResult, SourceDef } from "@/lib/registries/sources/types";

/**
 * The designation lists, through OpenSanctions' mirror (CC BY-NC 4.0 — the registries page and
 * the terms credit it): NBCTF's own site sits behind a WAF challenge, which is recorded, never
 * worked around. `latest/<dataset>/index.json` redirects to the newest build; its resource URLs
 * pin that build, so the index and the entities always come from one run.
 */
export const OPENSANCTIONS_LATEST = "https://data.opensanctions.org/datasets/latest";
export const NBCTF_DATASET = "il_mod_terrorists";
export const WMD_DATASET = "il_wmd_sanctions";
export const datasetIndexUrl = (dataset: string) => `${OPENSANCTIONS_LATEST}/${dataset}/index.json`;
const ENTITIES = "entities.ftm.json";

/** One FollowTheMoney entity, as a line of entities.ftm.json carries it: every property a list of strings. */
export interface FtmEntity { id: string; schema: string; target?: boolean; properties: Record<string, string[] | undefined> }
interface DatasetIndex { last_change?: string; resources?: { name?: string; url?: string }[] }

export async function fetchDataset(http: Http, dataset: string): Promise<{ entities: FtmEntity[]; dataDate: string | null }> {
  const index = await fetchJson<DatasetIndex>(http, datasetIndexUrl(dataset));
  const url = index.resources?.find((r) => r.name === ENTITIES)?.url;
  if (!url) throw new Error(`${dataset}: ${ENTITIES} is not in the dataset index`);
  const { bytes } = await fetchBytes(http, url);
  const entities = new TextDecoder().decode(bytes).split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line) as FtmEntity);
  if (!entities.every((e) => typeof e?.id === "string" && typeof e.schema === "string" && e.properties && typeof e.properties === "object")) {
    throw new Error(`${dataset}: ${ENTITIES} holds a line that is not an entity`);
  }
  const date = index.last_change?.slice(0, 10) ?? "";
  return { entities, dataDate: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null };
}

/** The ID cells are free text mixing Israeli, Palestinian and foreign documents; every digit run of five or more is searchable. */
export function idDigits(text: string | null): number[] {
  const out: number[] = [];
  for (const m of (text ?? "").matchAll(/\d{5,}/g)) {
    const n = digitsValue(m[0]);
    if (n !== null && !out.includes(n)) out.push(n);
  }
  return out;
}

const HEBREW = /[֐-׿]/;
const ARABIC = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/;
const clean = (v: string) => v.replace(/\s+/g, " ").trim();
const distinct = (values: string[]) => [...new Set(values.map(clean).filter(Boolean))];
const prop = (e: FtmEntity, ...names: string[]) => distinct(names.flatMap((n) => e.properties[n] ?? []));
const textOf = (values: string[], sep: string) => (values.length ? values.join(sep) : null);

/** The first name in each script fills its column; every other name and alias is an alias. */
function splitNames(e: FtmEntity): { nameHe: string | null; nameAr: string | null; nameEn: string | null; aliases: string | null } {
  let nameHe: string | null = null, nameAr: string | null = null, nameEn: string | null = null;
  const rest: string[] = [];
  for (const name of prop(e, "name")) {
    if (HEBREW.test(name)) { if (nameHe === null) { nameHe = name; continue; } }
    else if (ARABIC.test(name)) { if (nameAr === null) { nameAr = name; continue; } }
    else if (nameEn === null) { nameEn = name; continue; }
    rest.push(name);
  }
  const aliases = distinct([...rest, ...prop(e, "alias", "weakAlias")]).filter((a) => a !== nameHe && a !== nameAr && a !== nameEn);
  return { nameHe, nameAr, nameEn, aliases: textOf(aliases, " · ") };
}

/**
 * What the entity's Sanction records say. Designated = the earliest start date. Cancelled = every
 * designation has an end date and the last one has passed (OpenSanctions then drops the entity's
 * `target` flag but keeps it in the file) — a partly lifted designation still stands.
 */
function designation(sanctions: FtmEntity[], today: string): { designated: string | null; cancelled: boolean; cancelledOn: string | null; designation: string | null } {
  const starts = sanctions.flatMap((s) => prop(s, "startDate")).sort();
  const ends = sanctions.map((s) => prop(s, "endDate").sort().at(-1) ?? null);
  const lastEnd = ends.every((d) => d !== null) ? [...(ends as string[])].sort().at(-1) ?? null : null;
  const cancelled = lastEnd !== null && lastEnd.slice(0, 10) <= today;
  const standing = cancelled ? sanctions : sanctions.filter((_, i) => ends[i] === null || ends[i]!.slice(0, 10) > today);
  return {
    designated: starts[0] ?? null,
    cancelled,
    cancelledOn: cancelled ? lastEnd : null,
    designation: textOf(distinct(standing.flatMap((s) => prop(s, "program"))), " · "),
  };
}

export interface IndividualRow {
  seq: number; designated: string | null; cancelled: boolean; cancelledOn: string | null;
  nameEn: string | null; nameHe: string | null; nameAr: string | null; aliases: string | null; nationality: string | null;
  idText: string | null; dob: string | null; designation: string | null; ids: number[];
}

export interface OrgRow {
  seq: number; designated: string | null; cancelled: boolean; cancelledOn: string | null;
  nameHe: string | null; nameEn: string | null; nameAr: string | null; aliases: string | null;
  corpId: string | null; country: string | null; designation: string | null; ids: number[];
}

const ORG_SCHEMAS = new Set(["Organization", "Company", "LegalEntity"]);

/**
 * The designated people and bodies of one dataset: every Person / organisation that a Sanction
 * points at, in file order — linked entities that carry no designation of their own are left out.
 * Countries stay ISO codes; the page names them in the reader's language.
 */
export function parseDesignees(entities: FtmEntity[], today: string): { individuals: IndividualRow[]; orgs: OrgRow[] } {
  const sanctions = new Map<string, FtmEntity[]>();
  for (const e of entities) {
    if (e.schema !== "Sanction") continue;
    for (const id of e.properties.entity ?? []) sanctions.set(id, [...(sanctions.get(id) ?? []), e]);
  }
  const individuals: IndividualRow[] = [];
  const orgs: OrgRow[] = [];
  for (const e of entities) {
    const own = sanctions.get(e.id);
    if (!own) continue;
    const d = designation(own, today);
    if (e.schema === "Person") {
      const docs = prop(e, "idNumber", "passportNumber");
      individuals.push({
        seq: individuals.length + 1, ...d, ...splitNames(e),
        nationality: textOf(distinct(prop(e, "nationality", "citizenship", "country").map((c) => c.toLowerCase())), ", "),
        idText: textOf(docs, "\n"), dob: prop(e, "birthDate").sort()[0] ?? null, ids: docs.flatMap(idDigits).filter((n, i, a) => a.indexOf(n) === i),
      });
    } else if (ORG_SCHEMAS.has(e.schema)) {
      const docs = prop(e, "registrationNumber", "taxNumber", "idNumber");
      orgs.push({
        seq: orgs.length + 1, ...d, ...splitNames(e),
        corpId: textOf(docs, "\n"), country: textOf(distinct(prop(e, "country", "jurisdiction").map((c) => c.toLowerCase())), ", "),
        ids: docs.flatMap(idDigits).filter((n, i, a) => a.indexOf(n) === i),
      });
    }
  }
  return { individuals, orgs };
}

/** Shared by every list: the name index and the id digits, keyed by our own row id. */
function fillNamesAndIds(db: RegistriesDb, table: string, rows: { names: (string | null)[]; ids: number[] }[]): void {
  db.exec(`create virtual table ${table}_names_new using fts5(names, ${FTS_OPTIONS}); create table ${table}_ids_new (row integer not null, digits integer not null)`);
  const name = db.prepare(`insert into ${table}_names_new (rowid, names) values (?, ?)`);
  const id = db.prepare(`insert into ${table}_ids_new values (?, ?)`);
  db.transaction(() => {
    rows.forEach((r, i) => {
      name.run(i + 1, normalizeName(r.names.filter(Boolean).join(" ")));
      for (const d of r.ids) id.run(i + 1, d);
    });
  })();
  db.exec(`create index ${indexName(`${table}_ids`)} on ${table}_ids_new (digits)`);
}

const today = () => new Date().toISOString().slice(0, 10);

function individualsSource(id: SourceId, dataset: string): SourceDef {
  return {
    id,
    tables: [id, `${id}_names`, `${id}_ids`],
    async load(db, http): Promise<LoadResult> {
      const data = await fetchDataset(http, dataset);
      const rows = parseDesignees(data.entities, today()).individuals;
      db.exec(`create table ${id}_new (id integer primary key, seq integer, designated text, cancelled integer not null, cancelled_on text, name_en text, name_he text, name_ar text, aliases text, nationality text, id_text text, dob text, designation text)`);
      const insert = db.prepare(`insert into ${id}_new values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      db.transaction(() => {
        rows.forEach((r, i) => insert.run(i + 1, r.seq, r.designated, r.cancelled ? 1 : 0, r.cancelledOn, r.nameEn, r.nameHe, r.nameAr, r.aliases, r.nationality, r.idText, r.dob, r.designation));
      })();
      fillNamesAndIds(db, id, rows.map((r) => ({ names: [r.nameEn, r.nameHe, r.nameAr, r.aliases], ids: r.ids })));
      return { rowCount: rows.length, dataDate: data.dataDate };
    },
  };
}

function orgsSource(id: SourceId, dataset: string): SourceDef {
  return {
    id,
    tables: [id, `${id}_names`, `${id}_ids`],
    async load(db, http): Promise<LoadResult> {
      const data = await fetchDataset(http, dataset);
      const rows = parseDesignees(data.entities, today()).orgs;
      db.exec(`create table ${id}_new (id integer primary key, seq integer, designated text, cancelled integer not null, cancelled_on text, name_he text, name_en text, name_ar text, aliases text, corp_id text, country text, designation text)`);
      const insert = db.prepare(`insert into ${id}_new values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      db.transaction(() => {
        rows.forEach((r, i) => insert.run(i + 1, r.seq, r.designated, r.cancelled ? 1 : 0, r.cancelledOn, r.nameHe, r.nameEn, r.nameAr, r.aliases, r.corpId, r.country, r.designation));
      })();
      fillNamesAndIds(db, id, rows.map((r) => ({ names: [r.nameHe, r.nameEn, r.nameAr, r.aliases], ids: r.ids })));
      return { rowCount: rows.length, dataDate: data.dataDate };
    },
  };
}

export const nbctfIndividuals = individualsSource("nbctf_individuals", NBCTF_DATASET);
export const nbctfOrgs = orgsSource("nbctf_orgs", NBCTF_DATASET);
export const wmdIndividuals = individualsSource("wmd_individuals", WMD_DATASET);
export const wmdOrgs = orgsSource("wmd_orgs", WMD_DATASET);
