import { describe, expect, it } from "vitest";
import { openRegistriesDb } from "@/lib/registries/db";
import { NBCTF_DATASET, WMD_DATASET, datasetIndexUrl, fetchDataset, idDigits, nbctfIndividuals, nbctfOrgs, parseDesignees, wmdIndividuals, wmdOrgs, type FtmEntity } from "@/lib/registries/sources/opensanctions";
import { NBCTF_ENTITIES, WMD_ENTITIES, datasetRoutes, designationRoutes, entitiesUrl, httpOf, jsonResponse, tmpRegistriesFile } from "./registries-fixtures";

const TODAY = "2026-09-13";

describe("idDigits", () => {
  it("takes every run of five or more digits out of free text, once each", () => {
    expect(idDigits('ת"ז: 123456782; passport A1234567, 123456782, code 12')).toEqual([123456782, 1234567]);
    expect(idDigits(null)).toEqual([]);
  });
});

describe("parseDesignees", () => {
  const { individuals, orgs } = parseDesignees(NBCTF_ENTITIES, TODAY);

  it("keeps only the entities a Sanction points at, people and bodies apart", () => {
    expect(individuals.map((r) => r.nameEn ?? r.nameAr)).toEqual(["JOHN EXAMPLE", "OMAR SAMPLE"]);
    expect(orgs.map((r) => r.nameEn)).toEqual(["EXAMPLE FUND"]);
  });

  it("puts the first name of each script in its column and collects the documents' digits", () => {
    expect(individuals[0]).toEqual({
      seq: 1, designated: "2026-09-10", cancelled: false, cancelledOn: null, nameEn: "JOHN EXAMPLE", nameHe: "ג'ון דוגמה", nameAr: null, aliases: null,
      nationality: "ps", idText: 'ת"ז: 123456782\nA1234567', dob: "1970-02-01", designation: "הכרזה לדוגמה", ids: [123456782, 1234567],
    });
  });

  it("reads a designation whose every end date has passed as cancelled on its last one", () => {
    expect(individuals[1]).toMatchObject({ designated: "2019-05-01", cancelled: true, cancelledOn: "2020-01-01", designation: "הכרזה ישנה" });
    // ...and as standing while that date is still ahead
    expect(parseDesignees(NBCTF_ENTITIES, "2019-12-31").individuals[1]).toMatchObject({ cancelled: false, cancelledOn: null });
  });

  it("keeps a partly lifted designation standing, with the programs still in force", () => {
    const entities: FtmEntity[] = [
      { id: "p", schema: "Person", target: true, properties: { name: ["JANE EXAMPLE"] } },
      { id: "a", schema: "Sanction", properties: { entity: ["p"], startDate: ["2010-01-01"], endDate: ["2015-01-01"], program: ["old"] } },
      { id: "b", schema: "Sanction", properties: { entity: ["p"], startDate: ["2016-01-01"], program: ["current"] } },
    ];
    expect(parseDesignees(entities, TODAY).individuals[0]).toMatchObject({ designated: "2010-01-01", cancelled: false, cancelledOn: null, designation: "current" });
  });

  it("takes the earliest start date for an organisation and keeps its other names as aliases", () => {
    expect(orgs[0]).toEqual({
      seq: 1, designated: "2026-03-25", cancelled: false, cancelledOn: null, nameHe: "קרן דוגמה", nameEn: "EXAMPLE FUND", nameAr: null,
      aliases: "הקרן · EXAMPLE-FUND LTD", corpId: "510000003", country: "gb", designation: "הכרזה", ids: [510000003],
    });
  });

  it("reads the WMD list's Latin names, passport number and partial birth date", () => {
    const wmd = parseDesignees(WMD_ENTITIES, TODAY);
    expect(wmd.individuals).toEqual([{
      seq: 1, designated: "2018-07-12", cancelled: false, cancelledOn: null, nameEn: "KIM EXAMPLE", nameHe: null, nameAr: null, aliases: "KIM E.",
      nationality: "kp", idText: "400000006", dob: "1965", designation: null, ids: [400000006],
    }]);
    expect(wmd.orgs.map((r) => [r.nameEn, r.country])).toEqual([["EXAMPLE TRADING CO", "kp"]]);
  });
});

describe("fetchDataset", () => {
  it("follows the index to that build's entities and dates the data by its last change", async () => {
    const data = await fetchDataset(httpOf(datasetRoutes(NBCTF_DATASET, NBCTF_ENTITIES)), NBCTF_DATASET);
    expect(data.entities).toHaveLength(NBCTF_ENTITIES.length);
    expect(data.dataDate).toBe("2026-07-02");
  });

  it("fails when the index lists no entities file", async () => {
    const http = httpOf({ [datasetIndexUrl(WMD_DATASET)]: () => jsonResponse({ resources: [] }) });
    await expect(fetchDataset(http, WMD_DATASET)).rejects.toThrow(/entities\.ftm\.json/);
  });

  it("fails on a line that is not an entity", async () => {
    const http = httpOf({
      [datasetIndexUrl(WMD_DATASET)]: () => jsonResponse({ resources: [{ name: "entities.ftm.json", url: entitiesUrl(WMD_DATASET) }] }),
      [entitiesUrl(WMD_DATASET)]: () => new Response('{"id":"x"}\n', { headers: { "content-type": "application/json+ftm" } }),
    });
    await expect(fetchDataset(http, WMD_DATASET)).rejects.toThrow(/not an entity/);
  });
});

describe("designation loaders", () => {
  it("fill rows, names and ids for every list", async () => {
    const db = openRegistriesDb(tmpRegistriesFile());
    const http = httpOf(designationRoutes());
    expect(await nbctfIndividuals.load(db, http)).toEqual({ rowCount: 2, dataDate: "2026-07-02" });
    expect(db.prepare("select seq from nbctf_individuals_new where id in (select row from nbctf_individuals_ids_new where digits = ?)").all(123456782)).toEqual([{ seq: 1 }]);
    expect(db.prepare("select rowid from nbctf_individuals_names_new where nbctf_individuals_names_new match ?").all('"גון"*')).toEqual([{ rowid: 1 }]);
    expect(await nbctfOrgs.load(db, http)).toEqual({ rowCount: 1, dataDate: "2026-07-02" });
    expect(db.prepare("select rowid from nbctf_orgs_names_new where nbctf_orgs_names_new match ?").all('"example" "fund"*')).toEqual([{ rowid: 1 }]);
    expect(await wmdIndividuals.load(db, http)).toEqual({ rowCount: 1, dataDate: "2026-11-13" });
    expect(db.prepare("select seq from wmd_individuals_new where id in (select row from wmd_individuals_ids_new where digits = ?)").all(400000006)).toEqual([{ seq: 1 }]);
    expect(await wmdOrgs.load(db, http)).toEqual({ rowCount: 1, dataDate: "2026-11-13" });
  });
});
