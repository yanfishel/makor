import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import en from "@/messages/en.json";
import he from "@/messages/he.json";
import { ClientsTable, type ClientListItem } from "@/components/clients/ClientsPanel";
import { PayerChip } from "@/components/clients/PayerChip";

const wrap = (el: ReactElement, locale: "en" | "he" = "en") =>
  renderToStaticMarkup(<NextIntlClientProvider locale={locale} messages={locale === "en" ? en : he} timeZone="UTC">{el}</NextIntlClientProvider>);

const client = (over: Partial<ClientListItem>): ClientListItem => ({
  id: "c1", name: "Acme Ltd", note: null, keyLast4: null, createdAt: "2026-12-01T10:00:00Z", updatedAt: "2026-12-01T10:00:00Z", deletedAt: null, payer: "server", activeKeys: 2, ...over,
});

describe("PayerChip", () => {
  it("names who pays, with the last four digits of the key where there is one", () => {
    expect(wrap(<PayerChip payer="client" clientLast4="1234" ownerLast4={null} />)).toMatch(/Client key <bdi[^>]*>…1234<\/bdi>/);
    expect(wrap(<PayerChip payer="owner" clientLast4={null} ownerLast4="abcd" />)).toMatch(/Your key <bdi[^>]*>…abcd<\/bdi>/);
    expect(wrap(<PayerChip payer="server" clientLast4={null} ownerLast4={null} />)).toContain("Server key");
    expect(wrap(<PayerChip payer="none" clientLast4={null} ownerLast4={null} />)).toContain("No key");
    expect(wrap(<PayerChip payer="local" clientLast4={null} ownerLast4={null} />)).toContain("Local engine");
  });
  it("colours each payer by its own token; no key is the destructive tone", () => {
    expect(wrap(<PayerChip payer="client" clientLast4="1234" ownerLast4={null} />)).toContain("text-payer-client");
    expect(wrap(<PayerChip payer="none" clientLast4={null} ownerLast4={null} />)).toContain("text-destructive");
  });
});

describe("ClientsTable", () => {
  it("renders a row per client with its payer, active keys and creation date, linked to its page", () => {
    const html = wrap(<ClientsTable clients={[client({}), client({ id: "c2", name: "Beta", payer: "client", keyLast4: "9876", activeKeys: 0 })]} ownerLast4={null} />);
    expect(html).toContain("Acme Ltd");
    expect(html).toContain("Beta");
    expect(html).toContain("/app/clients/c1");
    expect(html).toMatch(/Client key <bdi[^>]*>…9876<\/bdi>/);
    expect(html).toContain("2026-12-01");
  });
  it("shows the No key state", () => {
    expect(wrap(<ClientsTable clients={[client({ payer: "none" })]} ownerLast4={null} />)).toContain("No key");
  });
  it("shows an empty state without clients", () => {
    expect(wrap(<ClientsTable clients={[]} ownerLast4={null} />)).toContain(en.clients.empty);
  });
  it("renders in Hebrew", () => {
    expect(wrap(<ClientsTable clients={[client({ payer: "none" })]} ownerLast4={null} />, "he")).toContain(he.clients.payer.none);
  });
});
