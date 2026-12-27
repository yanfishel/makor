import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import en from "@/messages/en.json";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DocumentsTable } from "@/components/DocumentsTable";

/* The row click navigates through the app router, which a static render has no instance of. */
vi.mock("@/i18n/routing", async (orig) => ({ ...(await orig<typeof import("@/i18n/routing")>()), useRouter: () => ({ push: () => {} }) }));
import type { DocumentMeta, OwnerDocumentMeta } from "@/lib/documents";

const row = (over: Partial<DocumentMeta>): DocumentMeta => ({
  id: "d1", createdAt: "2026-09-06T12:00:00Z", status: 200, docType: "cheque", verdict: "partial", sefach: false, mode: "trial", source: "ui",
  backend: "anthropic", model: "claude-opus-5", tokensIn: 1500, tokensOut: 400, tokensCached: 0, latencyMs: 21000, costUsd: 0.0452, errorCode: null, hasResult: false, registries: null, ...over,
});
const render = (rows: DocumentMeta[], clients = false) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <TooltipProvider>
        <DocumentsTable rows={rows} locale="en" clients={clients} />
      </TooltipProvider>
    </NextIntlClientProvider>,
  );

describe("DocumentsTable", () => {
  it("shows tokens as in / out with the latency under them, and the cost after them — no latency, source or engine column", () => {
    const html = render([row({})]);
    expect(html).not.toContain(">Latency<");
    expect(html).not.toContain(">Source<");
    expect(html).not.toContain(">Engine<");
    expect(html).not.toContain(">Anthropic<");
    expect(html).toContain("21.0s");
    expect(html.indexOf("Tokens")).toBeLessThan(html.indexOf("Cost"));
    expect(html).toContain("1,500 / 400");
    expect(html).toContain("$0.045");
  });
  it("shows the latency under the tokens, readable on touch and by keyboard, not in a tip", () => {
    const html = render([row({})]);
    expect(html).toMatch(/<td[^>]*>[\s\S]*?1,500 \/ 400[\s\S]*?21\.0s[\s\S]*?<\/td>/);
    expect(html).not.toContain('data-tip="21.0s"');
  });
  it("gives every dir=ltr island lang=en", () => {
    expect((render([row({})]).match(/<[^>]*dir="ltr"[^>]*>/g) ?? []).filter((t) => !t.includes('lang="en"'))).toEqual([]);
  });
  it("gives no latency tip where there is no latency", () => {
    expect(render([row({ status: 102, latencyMs: null as unknown as number })])).not.toContain('data-tip="—"');
  });
  it("shows a dash for the cost of an ollama document", () => {
    const html = render([row({ backend: "ollama", costUsd: null })]);
    expect(html).toContain("1,500 / 400");
    expect(html.match(/—/g)?.length).toBeGreaterThanOrEqual(1);
  });
  it("labels the document family, verdict, status and source for humans", () => {
    const html = render([row({ docType: "cheque_back", verdict: "verified", source: "api" })]);
    expect(html).toContain(">Cheque<");
    expect(html).not.toContain(">cheque_back<");
    expect(html).toContain('data-tip="cheque_back"'); // the region type stays reachable as the chip's tooltip
    expect(html).toContain(">Verified<");
    expect(html).toContain(">OK<");
    expect(html).toMatch(/<td[^>]*>[\s\S]*?2026[\s\S]*?>API<[\s\S]*?<\/td>/); // the source rides in the date cell
    expect(html).toContain("text-doc-cheque");
    expect(html).toContain("text-source-api");
  });
  it("names an organisation document itself, in its group's colour", () => {
    const html = render([row({ docType: "financial_service_license" })]);
    expect(html).toContain(">Financial service license<");
    expect(html).toContain('data-doc-family="organization_documents"');
    expect(html).toContain("text-doc-organization-documents");
  });
  it("keeps the status short and puts the error code in the title", () => {
    const html = render([row({ status: 502, errorCode: "ENGINE_ERROR" })]);
    expect(html).toContain(">Failed<");
    expect(html).toContain('data-tip="ENGINE_ERROR"');
    expect(html).not.toContain("failed · ");
  });
  it("makes a row with a stored result clickable and links nothing", () => {
    const stored = render([row({ hasResult: true })]);
    expect(stored).not.toContain("<a ");
    expect(stored).toContain("cursor-pointer");
    expect(stored).toContain('data-href="/app/documents/d1"');
    const plain = render([row({ hasResult: false })]);
    expect(plain).not.toContain("cursor-pointer");
    expect(plain).not.toContain("data-href");
  });
  it("renders the date without the UTC suffix and with the full timestamp as its tooltip", () => {
    const html = render([row({})]);
    expect(html).not.toContain("UTC");
    expect(html).toContain('data-tip="2026-09-06T12:00:00Z"');
  });
  it("says so when there are no rows", () => {
    expect(render([])).toContain(en.dashboard.empty);
  });
  it("registries column: a match pill with the summary as its tip, an info pill for info-only matches, a warning on error, nothing when unchecked", () => {
    const html = render([
      row({ id: "a", registries: { alerts: [{ source: "boi_accounts", by: "account", count: 1 }], infos: [] } }),
      row({ id: "b", registries: { alerts: [], infos: [{ source: "companies", by: "id", count: 1 }] } }),
      row({ id: "c", registries: { error: "REGISTRIES_UNAVAILABLE" } }),
      row({ id: "d", registries: null }),
    ]);
    expect(html.indexOf("Verdict")).toBeLessThan(html.indexOf("Registries"));
    expect(html).toContain(">match<");
    expect(html).toContain('data-tip="Bank of Israel: restricted accounts — by account (1)"');
    expect(html).toContain('data-tip="info: Registrar of Companies — by number (1)"');
    const infoCell = html.split("<tr")[3].split("<td")[4];
    expect(infoCell).toContain(">info<");
    expect(infoCell).not.toContain(">—<");
    expect(html).toContain(">check failed<");
  });
  it("registries column: a check that looked nothing up is an empty cell, not a clean dash; an old row without checked keeps the dash", () => {
    // the fourth cell of the only row, up to the next cell
    const cells = (registries: DocumentMeta["registries"]) => render([row({ registries })]).split("<td")[4];
    expect(cells({ alerts: [{ source: "boi_accounts", by: "account", count: 1 }], infos: [], checked: ["account"] })).toContain(">match<");
    expect(cells({ alerts: [], infos: [], checked: [] })).not.toContain("—");
    expect(cells({ alerts: [], infos: [], checked: ["id_number"] })).toContain("—");
    expect(cells({ alerts: [], infos: [] })).toContain("—");
  });
});

const owned = (over: Partial<OwnerDocumentMeta>): OwnerDocumentMeta => ({ ...row({}), clientId: null, clientName: null, clientDeleted: false, ...over });

describe("DocumentsTable with clients", () => {
  it("names each row's client second, own documents as such, a deleted client marked", () => {
    const html = render([owned({ id: "o" }), owned({ id: "a", clientId: "c1", clientName: "Acme Ltd" }), owned({ id: "g", clientId: "c2", clientName: "Gone Ltd", clientDeleted: true })], true);
    expect(html.indexOf(">Client<")).toBeGreaterThan(html.indexOf(">Date<"));
    expect(html.indexOf(">Client<")).toBeLessThan(html.indexOf(">Type<"));
    expect(html).toContain(en.documents.ownClient);
    expect(html).toMatch(/<span[^>]*dir="auto"[^>]*>Acme Ltd<\/span>/);
    expect(html).toContain(en.reports.deletedClient);
  });
  it("never opens a client's document, even one with a stored result, and says where the result stays", () => {
    const html = render([owned({ id: "a", clientId: "c1", clientName: "Acme Ltd", hasResult: true })], true);
    expect(html).not.toContain("data-href");
    expect(html).not.toContain("cursor-pointer");
    expect(html).toContain(`data-tip="${en.documents.resultWithClient.replace(/'/g, "&#x27;")}"`);
  });
  it("still opens the owner's own stored result", () => {
    expect(render([owned({ id: "o", hasResult: true })], true)).toContain('data-href="/app/documents/o"');
  });
  it("has no client column without clients", () => {
    expect(render([row({})])).not.toContain(">Client<");
  });
});
