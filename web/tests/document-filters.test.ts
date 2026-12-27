import { describe, expect, it } from "vitest";
import { filtersHref, parseFilters } from "@/lib/document-filters";

describe("parseFilters", () => {
  it("maps the query names to filter keys and drops empty values", () => {
    expect(parseFilters({ type: "cheque", verdict: "", status: "ok", source: "api", from: "2026-09-01", to: "2026-09-10" }))
      .toEqual({ family: "cheque", status: "ok", source: "api", from: "2026-09-01", to: "2026-09-10" });
    expect(parseFilters({})).toEqual({});
  });
  it("reads the client filter: own, or a client's id", () => {
    expect(parseFilters({ client: "own" })).toEqual({ client: "own" });
    expect(parseFilters({ client: "c1" })).toEqual({ client: "c1" });
  });
  it("takes the first value of a repeated parameter", () => {
    expect(parseFilters({ type: ["cheque", "other"] })).toEqual({ family: "cheque" });
  });
  it("ignores the retired engine parameter, so an old link never filters by what the page no longer shows", () => {
    expect(parseFilters({ engine: "ollama", type: "cheque" })).toEqual({ family: "cheque" });
  });
  it("ignores an unknown status and a malformed date", () => {
    expect(parseFilters({ status: "weird", from: "yesterday", to: "2026-9-1" })).toEqual({});
  });
});

describe("filtersHref", () => {
  it("is the bare list path without filters or page", () => {
    expect(filtersHref({})).toBe("/app/documents");
    expect(filtersHref({}, 1)).toBe("/app/documents");
  });
  it("serialises the active filters under their query names, page last", () => {
    expect(filtersHref({ family: "cheque", source: "api" }, 3)).toBe("/app/documents?type=cheque&source=api&page=3");
    expect(filtersHref({ from: "2026-09-01" })).toBe("/app/documents?from=2026-09-01");
    expect(filtersHref({ client: "c1", family: "cheque" })).toBe("/app/documents?type=cheque&client=c1");
  });
});
