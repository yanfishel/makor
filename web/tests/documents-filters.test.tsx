import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import en from "@/messages/en.json";
import { DocumentsFilters } from "@/components/DocumentsFilters";
import { filtersKey } from "@/lib/document-filters";
import type { DocumentFacets } from "@/lib/documents";

const facets: DocumentFacets = { families: ["cheque", "teudat_zehut"], verdicts: ["verified"], backends: ["ollama"], sources: ["ui"] };
type Props = Parameters<typeof DocumentsFilters>[0];
const render = (filters: Props["filters"], f: Props["facets"] = facets) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <DocumentsFilters filters={filters} facets={f} locale="en" />
    </NextIntlClientProvider>,
  );

describe("DocumentsFilters", () => {
  it("is a GET form whose selects carry the URL parameter names and human labels for the facet values", () => {
    const html = render({});
    expect(html).toContain('method="get"');
    for (const name of ["type", "verdict", "status", "engine", "source", "from", "to"]) expect(html).toContain(`name="${name}"`);
    expect(html).toContain('<option value="teudat_zehut">Teudat Zehut</option>');
    expect(html).toContain('<option value="verified">Verified</option>');
    expect(html).toContain('<option value="failed">Failed</option>');
    expect(html).toContain('<option value="ollama">Ollama</option>');
    expect(html).toContain('<option value="ui">Web</option>');
    expect(html).not.toContain("Reset");
    expect(html).not.toContain('type="date"');
    expect(html).toContain("All time");
    expect(html).not.toContain(">Dates<"); // the range speaks for itself
  });
  it("gives the short-valued engine and source selects narrower columns", () => {
    expect(render({})).toContain("lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.75fr)_minmax(0,0.6fr)_auto_auto]");
  });
  it("preselects the active filters and offers a reset link", () => {
    const html = render({ family: "cheque", status: "ok", from: "2026-09-01" });
    expect(html).toContain('<option value="cheque" selected="">Cheque</option>');
    expect(html).toContain('<option value="ok" selected="">OK</option>');
    expect(html).toContain('value="2026-09-01"');
    expect(html).toContain('href="/app/documents"');
    expect(html).toContain("Reset");
  });
});

describe("the client filter", () => {
  const withClients = { ...facets, clients: [{ id: "c1", name: "Acme Ltd", deleted: false }, { id: "c2", name: "Gone Ltd", deleted: true }] };
  it("offers all, own documents and each client by name, a deleted one marked", () => {
    const html = render({}, withClients);
    expect(html).toContain('name="client"');
    expect(html).toContain(`<option value="own">${en.documents.ownClient}</option>`);
    expect(html).toContain('<option value="c1">Acme Ltd</option>');
    expect(html).toContain(`<option value="c2">Gone Ltd (${en.reports.deletedClient})</option>`);
  });
  it("comes first in the bar", () => {
    const html = render({}, withClients);
    expect(html.indexOf('name="client"')).toBeLessThan(html.indexOf('name="type"'));
  });
  it("is absent for a user without clients", () => {
    expect(render({})).not.toContain('name="client"');
  });
});

describe("the filter form's identity", () => {
  it("changes with every filter, so a navigation (Reset too) remounts the form instead of keeping stale fields", () => {
    expect(filtersKey({})).toBe(filtersKey({}));
    for (const f of [{ family: "cheque" }, { client: "own" }, { from: "2026-12-05" }, { to: "2026-12-11" }] as const) expect(filtersKey(f)).not.toBe(filtersKey({}));
  });
});
