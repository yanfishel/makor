import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import en from "@/messages/en.json";
import { DocumentsDates, DocumentsFilters } from "@/components/DocumentsFilters";
import type { DocumentFacets } from "@/lib/documents";

const facets: DocumentFacets = { families: ["cheque", "teudat_zehut"], verdicts: ["verified"], backends: ["ollama"], sources: ["ui"] };
type Props = Parameters<typeof DocumentsFilters>[0];
const render = (filters: Props["filters"], f: Props["facets"] = facets) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <DocumentsFilters filters={filters} facets={f} />
    </NextIntlClientProvider>,
  );
const dates = (filters: Props["filters"]) =>
  renderToStaticMarkup(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><DocumentsDates filters={filters} locale="en" /></NextIntlClientProvider>);

describe("DocumentsFilters", () => {
  it("is a GET form whose selects carry the URL parameter names and human labels for the facet values", () => {
    const html = render({});
    expect(html).toContain('method="get"');
    for (const name of ["type", "verdict", "status", "engine", "source"]) expect(html).toContain(`name="${name}"`);
    expect(html).toContain('<option value="teudat_zehut">Teudat Zehut</option>');
    expect(html).toContain('<option value="verified">Verified</option>');
    expect(html).toContain('<option value="failed">Failed</option>');
    expect(html).toContain('<option value="ollama">Ollama</option>');
    expect(html).toContain('<option value="ui">Web</option>');
    expect(html).not.toContain("Reset");
    expect(html).not.toContain('type="date"');
    expect(html).not.toContain("All time"); // the dates are the page header's
  });
  it("preselects the active filters and offers a reset link", () => {
    const html = render({ family: "cheque", status: "ok", from: "2026-09-01" });
    expect(html).toContain('<option value="cheque" selected="">Cheque</option>');
    expect(html).toContain('<option value="ok" selected="">OK</option>');
    expect(html).toMatch(/<input[^>]*type="hidden"[^>]*name="from"[^>]*value="2026-09-01"|<input[^>]*name="from"[^>]*type="hidden"[^>]*value="2026-09-01"/); // kept across a select change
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
  it("is absent for a user without clients", () => {
    expect(render({})).not.toContain('name="client"');
  });
});

describe("DocumentsDates", () => {
  it("is a GET form of its own that keeps the other filters across a pick", () => {
    const html = dates({ family: "cheque", client: "c1", from: "2026-09-01" });
    expect(html).toContain('method="get"');
    expect(html).toContain("2026");
    expect(html).toMatch(/type="hidden"[^>]*name="type"[^>]*value="cheque"|name="type"[^>]*type="hidden"[^>]*value="cheque"/);
    expect(html).toMatch(/name="client"[^>]*value="c1"/);
    expect(html.match(/name="from"/g)?.length).toBe(1);
  });
});
