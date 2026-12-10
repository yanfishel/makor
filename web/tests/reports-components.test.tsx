import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { TooltipProvider } from "@/components/ui/tooltip";
import en from "@/messages/en.json";
import he from "@/messages/he.json";
import { OwnersTable, ReportTable } from "@/components/reports/ReportTable";
import type { OwnerSummary, ReportRow, Totals } from "@/lib/reports";

const wrap = (el: ReactElement, locale: "en" | "he" = "en") =>
  renderToStaticMarkup(<NextIntlClientProvider locale={locale} messages={locale === "en" ? en : he} timeZone="UTC"><TooltipProvider>{el}</TooltipProvider></NextIntlClientProvider>);

const totals = (over: Partial<Totals> = {}): Totals => ({ docs: 3, ok: 2, failed: 1, pending: 0, tokensIn: 1200, tokensOut: 300, tokensCached: 0, costUsd: 0.0123 + 0.0456, unpriced: 0, byPayer: { server: { docs: 2, costUsd: 0.05 }, client: { docs: 1, costUsd: null } }, ...over });
const row = (over: Partial<ReportRow> = {}): ReportRow => ({ clientId: "c1", name: "Acme Ltd", deleted: false, totals: totals(), lastDocumentAt: "2026-12-05T10:00:00.000Z", ...over });

describe("ReportTable", () => {
  it("renders own, client and total rows; the cost goes through the USD formatter (no float noise)", () => {
    const html = wrap(<ReportTable rows={[row({ clientId: null, name: null }), row()]} total={totals()} locale="en" perspective="self" />);
    expect(html).toContain(en.reports.own);
    expect(html).toContain("Acme Ltd");
    expect(html).toContain(en.reports.total);
    expect(html).toContain("$0.058");
    expect(html).not.toContain("0.05790000000000001");
    expect(html).toContain("1,200 / 300");
  });
  it("links a client row to its page only when asked, and marks a deleted client", () => {
    const linked = wrap(<ReportTable rows={[row()]} locale="en" perspective="self" linkClients />);
    expect(linked).toContain('href="/app/clients/c1"');
    const plain = wrap(<ReportTable rows={[row({ deleted: true })]} locale="en" perspective="other" />);
    expect(plain).not.toContain("/app/clients/");
    expect(plain).toContain(en.reports.deletedClient);
  });
  it("shows the unpriced hint only where documents lack a price, and a dash for no price at all", () => {
    const hint = wrap(<ReportTable rows={[row({ totals: totals({ unpriced: 2 }) })]} locale="en" perspective="self" />);
    expect(hint).toContain("2 unpriced");
    expect(wrap(<ReportTable rows={[row()]} locale="en" perspective="self" />)).not.toContain("unpriced");
    expect(wrap(<ReportTable rows={[row({ totals: totals({ costUsd: null, unpriced: 3, byPayer: {} }) })]} locale="en" perspective="self" />)).toContain("—");
  });
  it("splits the payers as chips, the owner's own key named by whose it is", () => {
    const self = wrap(<ReportTable rows={[row({ totals: totals({ byPayer: { owner: { docs: 1, costUsd: null }, trial: { docs: 1, costUsd: null }, unknown: { docs: 1, costUsd: null } } }) })]} locale="en" perspective="self" />);
    expect(self).toContain("Your key");
    expect(self).toContain(en.clients.payer.trial);
    expect(self).toContain(en.clients.payer.unknown);
    const other = wrap(<ReportTable rows={[row({ totals: totals({ byPayer: { owner: { docs: 1, costUsd: null } } }) })]} locale="en" perspective="other" />);
    expect(other).toContain(en.clients.payer.ownerOther.replace("'", "&#x27;"));
    expect(other).not.toContain("Your key");
  });
  it("renders an empty client list and Hebrew", () => {
    expect(wrap(<ReportTable rows={[]} locale="en" perspective="self" />)).toContain(en.reports.noClients);
    expect(wrap(<ReportTable rows={[row()]} total={totals()} locale="he" perspective="self" />, "he")).toContain(he.reports.total);
  });
});

const owner = (over: Partial<OwnerSummary> = {}): OwnerSummary => ({ ownerId: "m1", email: "m1@example.com", role: "manager", keyPolicy: "server", deleted: false, clients: 2, total: totals(), ...over });

describe("OwnersTable", () => {
  it("lists each owner linked to their report, with the total line", () => {
    const html = wrap(<OwnersTable owners={[owner()]} total={totals()} locale="en" />);
    expect(html).toContain("m1@example.com");
    expect(html).toContain('href="/app/reports/m1"');
    expect(html).toContain(en.reports.total);
  });
  it("labels a deleted manager's group, in both languages, and still links it", () => {
    const gone = owner({ ownerId: "gone", email: null, role: null, keyPolicy: null, deleted: true });
    const html = wrap(<OwnersTable owners={[gone]} total={totals()} locale="en" />);
    expect(html).toContain("Deleted manager");
    expect(html).toContain('href="/app/reports/gone"');
    expect(wrap(<OwnersTable owners={[gone]} total={totals()} locale="he" />, "he")).toContain(he.reports.deletedManager);
  });
});
