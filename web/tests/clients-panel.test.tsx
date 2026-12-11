import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import en from "@/messages/en.json";
import he from "@/messages/he.json";
import { ClientsPanelView, ClientsReport, ClientsTable, type ClientListItem, type ClientsPanelViewProps } from "@/components/clients/ClientsPanel";
import { clientsTabUrl, resolveClientsTab } from "@/components/clients/client-tabs";
import { navItems } from "@/components/app/nav-items";
import { DirectionProvider } from "@/components/ui/direction";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PayerChip } from "@/components/clients/PayerChip";

const wrap = (el: ReactElement, locale: "en" | "he" = "en") =>
  renderToStaticMarkup(<NextIntlClientProvider locale={locale} messages={locale === "en" ? en : he} timeZone="UTC"><DirectionProvider dir={locale === "he" ? "rtl" : "ltr"}><TooltipProvider>{el}</TooltipProvider></DirectionProvider></NextIntlClientProvider>);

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

describe("the sidebar's order", () => {
  const label = (k: string) => k;
  const hrefs = (role: "admin" | "manager" | "user") => navItems(role, label).map((i) => i.href);
  it("puts clients and reports before the API keys", () => {
    expect(hrefs("admin")).toEqual(["/app", "/app/extract", "/app/documents", "/app/registries", "/app/rates", "/app/clients", "/app/reports", "/app/keys", "/app/settings", "/app/users"]);
  });
  it("gives a manager clients but not the admin's reports or users", () => {
    expect(hrefs("manager")).toEqual(["/app", "/app/extract", "/app/documents", "/app/registries", "/app/rates", "/app/clients", "/app/keys", "/app/settings"]);
  });
  it("gives a user neither", () => {
    expect(hrefs("user")).toEqual(["/app", "/app/extract", "/app/documents", "/app/registries", "/app/rates", "/app/keys", "/app/settings"]);
  });
});

describe("the clients page's tab in the address", () => {
  it("lands the report when named, the clients otherwise", () => {
    expect(resolveClientsTab("report")).toBe("report");
    for (const v of [null, "", "keys", "clients"]) expect(resolveClientsTab(v)).toBe("clients");
  });
  it("leaves the clients tab bare and names the report", () => {
    expect(clientsTabUrl("/he/app/clients", "?tab=report", "clients")).toBe("/he/app/clients");
    expect(clientsTabUrl("/he/app/clients", "", "report")).toBe("/he/app/clients?tab=report");
  });
});

const view = (over: Partial<ClientsPanelViewProps> = {}): ClientsPanelViewProps => ({
  data: { clients: [client({})], owner_key_last4: null }, failed: false, report: <div>REPORT</div>, period: <div>PERIOD</div>, tab: "clients", onTab: () => {},
  dialog: null, edit: { name: "", note: "", keyInput: "", removeKey: false }, onEdit: () => {}, dialogError: null, busy: false,
  onNew: () => {}, onOpenEdit: () => {}, onDialogClose: () => {}, onSubmit: () => {},
  deleting: null, onDelete: () => {}, onDeleteClose: () => {}, onConfirmDelete: () => {}, ...over,
});

describe("ClientsPanelView", () => {
  it("heads the page with its title and New client, over the tabs", () => {
    const html = wrap(<ClientsPanelView {...view()} />);
    expect(html).toMatch(/<h1[^>]*>Clients<\/h1>/);
    expect(html.indexOf(en.clients.new)).toBeLessThan(html.indexOf('role="tablist"'));
  });
  it("has no intro on either tab: a new owner's empty list explains clients", () => {
    for (const tab of ["clients", "report"] as const) expect(wrap(<ClientsPanelView {...view({ tab })} />)).not.toContain("The people and companies");
    expect(wrap(<ClientsPanelView {...view({ data: { clients: [], owner_key_last4: null } })} />)).toContain(en.clients.emptyText);
  });
  it("offers New client on the clients tab and hides it on the report tab", () => {
    expect(wrap(<ClientsPanelView {...view()} />)).toContain(en.clients.new);
    expect(wrap(<ClientsPanelView {...view({ tab: "report" })} />)).not.toContain(en.clients.new);
  });
  it("puts the period in the header, opposite the title, only on the report tab", () => {
    const report = wrap(<ClientsPanelView {...view({ tab: "report" })} />);
    expect(report.indexOf("PERIOD")).toBeGreaterThan(report.indexOf("<h1"));
    expect(report.indexOf("PERIOD")).toBeLessThan(report.indexOf('role="tablist"'));
    expect(wrap(<ClientsPanelView {...view()} />)).not.toContain("PERIOD");
  });
  it("opens on the clients tab, with the report mounted but hidden", () => {
    const html = wrap(<ClientsPanelView {...view()} />);
    expect(html).toContain(">Clients<");
    expect(html).toContain(">Report<");
    expect(html).toContain("Acme Ltd");
    expect(html).toMatch(/<div[^>]*data-state="inactive"[^>]*class="[^"]*data-\[state=inactive\]:hidden[^"]*"[^>]*>[\s\S]*?REPORT|<div[^>]*class="[^"]*data-\[state=inactive\]:hidden[^"]*"[^>]*data-state="inactive"[^>]*>[\s\S]*?REPORT/);
  });
  it("shows the report, not the list, on the report tab", () => {
    const html = wrap(<ClientsPanelView {...view({ tab: "report" })} />);
    expect(html).toMatch(/data-state="active"[^>]*>[\s\S]*?REPORT/);
    expect(html).not.toContain("Acme Ltd");
  });
  it("renders both tabs in Hebrew, every dir=ltr island with lang=en", () => {
    for (const tab of ["clients", "report"] as const) {
      const html = wrap(<ClientsPanelView {...view({ tab })} />, "he");
      expect(html).toContain(he.clients.tabClients);
      expect((html.match(/<[^>]*dir="ltr"[^>]*>/g) ?? []).filter((t) => !t.includes('lang="en"'))).toEqual([]);
    }
  });
});

describe("ClientsTable", () => {
  it("gives each row an Edit button and a More actions menu, named for its client, and no loose Delete", () => {
    const html = wrap(<ClientsTable clients={[client({}), client({ id: "c2", name: "Beta" })]} ownerLast4={null} onEdit={() => {}} onDelete={() => {}} />);
    expect(html.match(/>Edit<\/button>/g)?.length).toBe(2);
    expect(html).toContain('aria-label="Edit Acme Ltd"');
    expect(html).toContain('aria-label="More actions for Beta"');
    expect(html).not.toContain(en.clients.delete);
  });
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

describe("LTR islands", () => {
  it("gives the creation date's LTR island lang=en", () => {
    const html = wrap(<ClientsTable clients={[client({})]} ownerLast4={null} />, "he");
    const bare = (html.match(/<[^>]*dir="ltr"[^>]*>/g) ?? []).filter((tag) => !tag.includes('lang="en"'));
    expect(html).toContain('dir="ltr"');
    expect(bare).toEqual([]);
  });
});

describe("ClientsReport", () => {
  it("is the owner's full report with its period, and neither a heading nor an intro (the tab names it)", () => {
    const html = renderToStaticMarkup(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><TooltipProvider><ClientsReport locale="en" /></TooltipProvider></NextIntlClientProvider>);
    expect(html).not.toContain("Own documents, every client");
    expect(html).not.toContain("<h2");
    expect(html).toContain(en.reports.period);
  });
});
