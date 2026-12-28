import { describe, expect, it } from "vitest";
import { PRICES_DATE } from "@/lib/pricing";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import en from "@/messages/en.json";
import he from "@/messages/he.json";
import { ApiDocs } from "@/components/ApiDocs";
import { CLIENT_KEY_ROWS, ENDPOINTS, ERROR_CODES, EXAMPLE_RESPONSE, snippets } from "@/lib/api-reference";
import { MODEL_CHOICES } from "@/lib/settings";

describe("api reference", () => {
  it("lists the image requirements as short bullets: one document per page, what is not guaranteed", () => {
    const html = renderToStaticMarkup(createElement(ApiDocs, { m: en.docs, siteUrl: "https://makor.example" }));
    expect(en.docs.image.items.length).toBeGreaterThanOrEqual(5);
    for (const item of en.docs.image.items) expect(item.length).toBeLessThan(220);
    expect(html).toContain("not guaranteed");
    expect(html).toContain("One document per");
    expect(html.match(/<li/g)!.length).toBeGreaterThanOrEqual(en.docs.image.items.length);
  });
  it("offers each example — extraction, registries search, rates, settings — as curl / Python / TypeScript tabs, curl first", () => {
    const html = renderToStaticMarkup(createElement(ApiDocs, { m: en.docs, siteUrl: "https://makor.example" }));
    const examples = html.slice(html.indexOf('id="snippets"'));
    const tabs = [...examples.matchAll(/role="tab"[^>]*>([^<]+)</g)].map((x) => x[1]);
    expect(tabs).toEqual(Array.from({ length: 4 }, () => ["curl", "Python", "TypeScript"]).flat());
    expect(examples.match(/role="tab"[^>]*aria-selected="true"[^>]*>curl</g)).toHaveLength(4);
    for (const title of Object.values(en.docs.snippetTitles)) expect(examples).toContain(title);
  });
  it("groups the endpoints into extraction, registries search, rates and settings, each with its own table, in that order", () => {
    const html = renderToStaticMarkup(createElement(ApiDocs, { m: en.docs, siteUrl: "https://makor.example" }));
    const at = (id: string) => html.indexOf(`id="${id}"`);
    expect(at("endpoints-extraction")).toBeGreaterThan(at("endpoints"));
    expect(at("endpoints-search")).toBeGreaterThan(at("endpoints-extraction"));
    expect(at("endpoints-rates")).toBeGreaterThan(at("endpoints-search"));
    expect(at("endpoints-settings")).toBeGreaterThan(at("endpoints-rates"));
    expect(at("limits")).toBeGreaterThan(at("endpoints-settings"));
    for (const e of ENDPOINTS) {
      const pos = html.indexOf(`>${e.path.replace(/&/g, "&amp;")}<`);
      const next = { extraction: "endpoints-search", search: "endpoints-rates", rates: "endpoints-settings", settings: "limits" }[e.group];
      expect(pos).toBeGreaterThan(at(`endpoints-${e.group}`));
      expect(pos).toBeLessThan(at(next));
    }
  });
  it("states the limits: the request budgets with 429 and Retry-After, uploads, waiting, trial, search rows, storage", () => {
    const html = renderToStaticMarkup(createElement(ApiDocs, { m: en.docs, siteUrl: "https://makor.example" }));
    const limits = html.slice(html.indexOf('id="limits"'), html.indexOf('id="response"'));
    for (const needle of ["30 requests a minute", "20 a minute", "60 a minute", "300 a minute per IP address", "ANON_RATE_LIMIT_PER_MIN", "API_RATES_RATE_LIMIT_PER_MIN", "RATE_LIMITED", "Retry-After", "30 MB", "50 rows", "store_results"]) expect(limits).toContain(needle);
    expect(he.docs.limits.items).toHaveLength(en.docs.limits.items.length);
  });
  it("lists the response shape as bullets that name the verdicts and the document types", () => {
    const html = renderToStaticMarkup(createElement(ApiDocs, { m: en.docs, siteUrl: "https://makor.example" }));
    expect(en.docs.responseItems.length).toBeGreaterThanOrEqual(5);
    for (const item of en.docs.responseItems) expect(item.length).toBeLessThan(270);
    expect(html).toContain("verified / partial / unverified / mismatch");
    expect(html).toContain("not_a_document");
    expect(html.match(/<li/g)!.length).toBeGreaterThanOrEqual(en.docs.image.items.length + en.docs.responseItems.length);
  });
  it("snippets point at the site, every language sends the bearer header, and each example calls its endpoint", () => {
    const s = snippets("https://makor.example");
    const calls = { extract: ["https://makor.example/api/v1/extract", "check_registries"], search: ["https://makor.example/api/v1/registries/search?id=510000003"], rates: ["https://makor.example/api/v1/rates", "/boi", "format", "xml"], settings: ["https://makor.example/api/v1/settings", "PATCH", "check_registries"] } as const;
    for (const [example, needles] of Object.entries(calls)) {
      for (const code of Object.values(s[example as keyof typeof s])) {
        expect(code).toContain("Bearer ak_");
        for (const needle of needles) expect(code.toLowerCase()).toContain(needle.toLowerCase());
      }
    }
  });
  it("states what a client key can do, between the endpoints and the limits, with CLIENT_KEY_FORBIDDEN for the settings", () => {
    const html = renderToStaticMarkup(createElement(ApiDocs, { m: en.docs, siteUrl: "https://makor.example" }));
    const at = (id: string) => html.indexOf(`id="${id}"`);
    expect(at("client-keys")).toBeGreaterThan(at("endpoints-settings"));
    expect(at("limits")).toBeGreaterThan(at("client-keys"));
    const section = html.slice(at("client-keys"), at("limits"));
    for (const r of CLIENT_KEY_ROWS) {
      for (const messages of [en, he]) expect(messages.docs.clientKeys.rows).toHaveProperty(r.key);
      for (const path of r.paths) expect(section).toContain(path);
    }
    expect(section).toContain("CLIENT_KEY_FORBIDDEN");
    expect(ERROR_CODES.map((e) => e.code)).toContain("CLIENT_KEY_FORBIDDEN");
  });
  it("names the models an extraction's `model` field accepts, since a client key cannot read the settings", () => {
    for (const messages of [en, he]) {
      const html = renderToStaticMarkup(createElement(ApiDocs, { m: messages.docs, siteUrl: "https://makor.example" }));
      for (const m of MODEL_CHOICES) expect(html).toContain(m.id);
      expect(html).not.toContain("{models}");
    }
  });
  it("every endpoint and error code has a description in both languages", () => {
    for (const e of ENDPOINTS) { expect(en.docs.endpoints).toHaveProperty(e.key); expect(he.docs.endpoints).toHaveProperty(e.key); }
    for (const e of ERROR_CODES) { expect(en.docs.errors).toHaveProperty(e.key); expect(he.docs.errors).toHaveProperty(e.key); }
  });
  it("documents the rates: both paths with the format and download parameters, a client key may read them, and their errors", () => {
    expect(ENDPOINTS.filter((e) => e.group === "rates").map((e) => e.path)).toEqual(["/api/v1/rates", "/api/v1/rates/:source?format=json|xml&download=1"]);
    expect(ERROR_CODES).toContainEqual({ status: 400, code: "INVALID_FORMAT", key: "INVALID_FORMAT" });
    expect(CLIENT_KEY_ROWS).toContainEqual({ key: "rates", paths: ["GET /api/v1/rates", "GET /api/v1/rates/:source"] });
    expect(ERROR_CODES).toContainEqual({ status: 404, code: "UNKNOWN_SOURCE", key: "UNKNOWN_SOURCE" });
    expect(ERROR_CODES).toContainEqual({ status: 503, code: "RATES_NOT_LOADED", key: "RATES_NOT_LOADED" });
  });
  it("lists the refusal of a cross-site session request, as docs/api.md does", () => {
    expect(ERROR_CODES).toContainEqual({ status: 403, code: "ORIGIN_FORBIDDEN", key: "ORIGIN_FORBIDDEN" });
  });
  it("lists the invite-only refusal a signed-in session without an invitation gets, as docs/api.md does", () => {
    expect(ERROR_CODES).toContainEqual({ status: 403, code: "INVITE_REQUIRED", key: "INVITE_REQUIRED" });
  });
  it("renders the tables, the example and LTR code blocks", () => {
    const html = renderToStaticMarkup(createElement(ApiDocs, { m: he.docs, siteUrl: "https://makor.example" }));
    for (const e of ENDPOINTS) expect(html).toContain(e.path.replace(/&/g, "&amp;"));
    for (const e of ERROR_CODES) expect(html).toContain(e.code);
    expect(html).toContain("123456782");
    expect((html.match(/<pre[^>]*dir="ltr"/g) ?? []).length).toBeGreaterThanOrEqual(4);
    expect(JSON.parse(EXAMPLE_RESPONSE).validation.overall).toBe("unverified");
    expect(html).toContain(PRICES_DATE);  // the cost footnote names the price list's date   // a card front has no MRZ — unverified by design (CLAUDE.md domain rules)
  });
});
