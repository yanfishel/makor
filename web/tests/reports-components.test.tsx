import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { TooltipProvider } from "@/components/ui/tooltip";
import en from "@/messages/en.json";
import he from "@/messages/he.json";
import { ReportDocumentsTable } from "@/components/reports/ReportDocuments";
import { OwnersTable, PayerSplit, ReportTable } from "@/components/reports/ReportTable";
import { ReportPanel, ownerDocumentsHref, reportFetch, shownScope } from "@/components/reports/ReportPanel";
import { ReportsOverview } from "@/components/reports/ReportsOverview";
import { clientTiles } from "@/components/reports/ClientReport";
import { rangeFromSearch } from "@/components/reports/period";
import { StatTiles } from "@/components/StatTiles";
import { createTranslator } from "next-intl";
import type { OwnerSummary, ReportDocument, ReportRow, Totals } from "@/lib/reports";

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
    expect(html).toContain('<bdi lang="en">1,200</bdi> / <bdi lang="en">300</bdi>');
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
    expect(wrap(<ReportTable rows={[row({ clientId: null, name: null })]} total={totals()} locale="en" perspective="self" />)).toContain(en.reports.noClients);
    // A client's own page (no total line) is never told there are no clients.
    expect(wrap(<ReportTable rows={[]} locale="en" perspective="self" />)).not.toContain(en.reports.noClients);
    expect(wrap(<ReportTable rows={[row()]} total={totals()} locale="he" perspective="self" />, "he")).toContain(he.reports.total);
  });
});

/** Every LTR island must also say `lang="en"`: Lightning CSS gates logical properties by :lang(), not dir. */
const ltrWithoutLang = (html: string) => (html.match(/<[^>]*dir="ltr"[^>]*>/g) ?? []).filter((tag) => !tag.includes('lang="en"'));

describe("payer cost and LTR islands", () => {
  it("prints each payer's cost beside its count, through the USD formatter, a dash where unpriced", () => {
    const html = wrap(<ReportTable rows={[row()]} locale="en" perspective="self" />);
    expect(html).toContain("$0.050");
    // The client bucket has no price: its share is a dash, never "$0.000".
    expect(html).not.toContain("$0.000");
  });
  it("explains on the Cost header that the cost is every payer's together", () => {
    const html = wrap(<ReportTable rows={[row()]} locale="en" perspective="self" />);
    expect(html).toContain(`data-tip="${en.reports.costHint.replace(/"/g, "&quot;").replace(/'/g, "&#x27;")}"`);
    expect(wrap(<OwnersTable owners={[owner()]} total={totals()} locale="en" />)).toContain("data-tip=");
  });
  it("gives every dir=ltr island lang=en, in Hebrew too", () => {
    const tables = [
      <ReportTable key="r" rows={[row({ clientId: null, name: null }), row({ totals: totals({ unpriced: 2 }) }), row({ clientId: "c9", deleted: true })]} total={totals({ unpriced: 2 })} locale="he" perspective="self" linkClients />,
      <ReportDocumentsTable key="d" items={[rdoc(), rdoc({ id: "d2", costUsd: null })]} locale="he" perspective="self" />,
      <OwnersTable key="o" owners={[owner(), owner({ ownerId: "gone", email: null, role: null, keyPolicy: null, deleted: true })]} total={totals()} locale="he" />,
    ];
    for (const el of tables) {
      const html = wrap(el, "he");
      expect(html).toContain('dir="ltr"');
      expect(ltrWithoutLang(html)).toEqual([]);
    }
  });
});

describe("the selected scope", () => {
  const rows = [row({ clientId: null, name: null }), row()];
  it("keeps a selection whose row is still in the report, drops one that left with the period", () => {
    expect(shownScope(rows, "c1")).toBe("c1");
    expect(shownScope(rows, "own")).toBe("own");
    expect(shownScope(rows, "c2")).toBeNull();
    expect(shownScope(null, "c1")).toBeNull();
    expect(shownScope(rows, null)).toBeNull();
  });
});

describe("a client's tiles", () => {
  const t = createTranslator({ locale: "en", messages: en, namespace: "reports" }) as unknown as Parameters<typeof clientTiles>[2];
  const tiles = (r: ReportRow | undefined, locale: "en" | "he" = "en") => clientTiles(r, locale, locale === "en" ? t : createTranslator({ locale: "he", messages: he, namespace: "reports" }) as unknown as Parameters<typeof clientTiles>[2]);
  const render = (r: ReportRow | undefined, locale: "en" | "he" = "en") => wrap(<StatTiles tiles={tiles(r, locale)} />, locale);
  const busy = row({ totals: totals({ docs: 3, ok: 2, failed: 1, pending: 0, tokensIn: 5958, tokensOut: 397, tokensCached: 12, costUsd: 0.058, unpriced: 1 }) });
  const clean = row({ totals: totals({ docs: 3, ok: 3, failed: 0, pending: 0, tokensCached: 0, unpriced: 0 }) });

  it("labels four tiles: documents, tokens in / out, cost, last document", () => {
    expect(tiles(busy).map((x) => x.label)).toEqual(["Documents", "Tokens in / out", "Cost", "Last document"]);
  });
  it("hints failed documents, cached tokens and unpriced successes only when there are any", () => {
    const html = render(busy);
    expect(html).toContain("2 succeeded · 1 failed · 0 pending");
    expect(html).toContain("12 cached");
    expect(html).toContain("1 unpriced");
    const quiet = render(clean);
    expect(quiet).not.toContain("succeeded");
    expect(quiet).not.toContain("cached");
    expect(quiet).not.toContain("unpriced");
  });
  it("sets every figure in an English LTR run: tokens per number, the cost as one", () => {
    const html = render(busy);
    expect(html).toContain('<bdi lang="en">5,958</bdi> / <bdi lang="en">397</bdi>');
    expect(html).toMatch(/<bdi lang="en">\$0\.058<\/bdi>/);
    expect(ltrWithoutLang(render(busy, "he"))).toEqual([]);
  });
  it("shows zeros and dashes for a client with no line in the period", () => {
    const html = render(undefined);
    expect(html).toMatch(/<span>0<\/span>/);
    expect(html).toContain('<bdi lang="en">0</bdi> / <bdi lang="en">0</bdi>');
    expect(html.match(/\u2014/g)?.length).toBe(2);
  });
});

describe("PayerSplit", () => {
  it("draws each payer's chip with its document count", () => {
    const html = wrap(<PayerSplit totals={totals({ byPayer: { local: { docs: 1, costUsd: null } } })} perspective="self" />);
    expect(html).toContain(en.clients.payer.local);
    expect(html).toMatch(/>1<span aria-hidden="true">·/);
  });
});

describe("cached tokens", () => {
  it("shows in / out / cached in a report line and a document row, and names all three in the header", () => {
    const html = wrap(<ReportTable rows={[row({ totals: totals({ tokensCached: 450 }) })]} locale="en" perspective="self" />);
    expect(html).toContain('<bdi lang="en">1,200</bdi> / <bdi lang="en">300</bdi> / <bdi lang="en">450</bdi>');
    expect(html).toContain("Tokens in / out / cached");
    expect(wrap(<ReportTable rows={[row()]} locale="he" perspective="self" />, "he")).toContain(he.reports.colTokens);
    expect(he.reports.own).toBe("מסמכים אישיים");
  });

  it("renders the triple in the page's direction, each number its own LTR run, so the first number sits under the first header word", () => {
    const triple = '<bdi lang="en">1,200</bdi> / <bdi lang="en">300</bdi> / <bdi lang="en">450</bdi>';
    for (const locale of ["en", "he"] as const) {
      const html = wrap(<ReportTable rows={[row({ totals: totals({ tokensCached: 450 }) })]} locale={locale} perspective="self" />, locale);
      expect(html).toContain(triple);
      expect(html).not.toMatch(/<td[^>]*dir="ltr"[^>]*>\s*<bdi/);
    }
  });

  it("states 'No clients yet.' once: the report's note is for a report with no embedding list", () => {
    const only = (props: { linkClients?: boolean }) => wrap(<ReportTable rows={[row({ clientId: null, name: null })]} total={totals()} locale="en" perspective="self" {...props} />);
    expect(only({})).toContain("No clients yet.");
    expect(only({ linkClients: true })).not.toContain("No clients yet.");
  });

  it("quotes with plain quotation marks in Hebrew", () => {
    expect(he.reports.costHint).not.toMatch(/[„“]/);
  });
});

const rdoc = (over: Partial<ReportDocument> = {}): ReportDocument => ({
  id: "d1", createdAt: "2026-12-05T10:00:00.000Z", status: 200, docType: "teudat_zehut", verdict: "verified",
  backend: "anthropic", model: "m", tokensIn: 1000, tokensOut: 100, tokensCached: 700, costUsd: 0.02, errorCode: null, keyName: "k1", payer: "client", ...over,
});

describe("ReportDocumentsTable", () => {
  it("has a verdict column with the verdict as a status badge, and the cached tokens", () => {
    const html = wrap(<ReportDocumentsTable items={[rdoc(), rdoc({ id: "d2", verdict: null })]} locale="en" perspective="self" />);
    expect(html).toContain(">Verdict<");
    expect(html).toContain(en.labels.verdicts.verified);
    expect(html).toContain('<bdi lang="en">1,000</bdi> / <bdi lang="en">100</bdi> / <bdi lang="en">700</bdi>');
  });
  it("names each row's payer as reportDocuments resolved it (a pre-migration byok row reads as the owner's key, not Unknown)", () => {
    const html = wrap(<ReportDocumentsTable items={[rdoc({ payer: "owner", keyName: null })]} locale="en" perspective="self" />);
    expect(html).toContain(en.clients.payer.owner);
    expect(html).not.toContain(en.clients.payer.unknown);
    expect(html).not.toContain(en.clients.payer.client);
  });
  it("carries no latency: the report's columns are the spec's metadata, and the cost cell is the cost alone", () => {
    const html = wrap(<ReportDocumentsTable items={[{ ...rdoc({ costUsd: 0.046 }), latencyMs: 8000 } as ReportDocument]} locale="en" perspective="self" />);
    expect(html).toContain("$0.046");
    expect(html).not.toContain("8.0s");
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
  it("prints no former user id for a deleted manager: the id lives only in the link target", () => {
    const html = wrap(<OwnersTable owners={[owner({ ownerId: "user_formerid9", email: null, role: null, keyPolicy: null, deleted: true })]} total={totals()} locale="en" />);
    expect(html).toContain('href="/app/reports/user_formerid9"');
    expect(html.match(/user_formerid9/g)).toHaveLength(1);
  });
});

describe("the period an address names", () => {
  const now = new Date(2026, 11, 11);
  it("takes a well-formed from/to pair", () => {
    expect(rangeFromSearch(new URLSearchParams("from=2026-11-01&to=2026-11-30&tab=documents"), now)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
  });
  it("falls back to this month on a missing, malformed or backwards bound", () => {
    for (const q of ["", "from=2026-11-01", "from=2026-11-01&to=nope", "from=2026-12-05&to=2026-12-01"]) expect(rangeFromSearch(new URLSearchParams(q), now)).toEqual({ from: "2026-12-01", to: "2026-12-11" });
  });
});

describe("where an owner's Documents button goes", () => {
  const q = "from=2026-12-01&to=2026-12-11";
  it("sends own documents to the documents page, filtered by the period", () => {
    expect(ownerDocumentsHref(row({ clientId: null, name: null }), q)).toBe("/app/documents?from=2026-12-01&to=2026-12-11");
  });
  it("sends a live client to its page's documents tab, with the period", () => {
    expect(ownerDocumentsHref(row(), q)).toBe("/app/clients/c1?tab=documents&from=2026-12-01&to=2026-12-11");
  });
  it("has no page for a deleted client", () => {
    expect(ownerDocumentsHref(row({ deleted: true }), q)).toBeNull();
  });
});

describe("ReportTable's Documents", () => {
  const href = (r: ReportRow) => ownerDocumentsHref(r, "from=2026-12-01&to=2026-12-11");
  it("is a link where the row has a page, and a button where it has not", () => {
    const html = wrap(<ReportTable rows={[row(), row({ clientId: "c2", name: "Gone", deleted: true })]} locale="en" perspective="self" documentsHref={href} onSelect={() => {}} />);
    expect(html).toMatch(/<a[^>]*href="\/app\/clients\/c1\?tab=documents&amp;from=2026-12-01&amp;to=2026-12-11"[^>]*>Documents<\/a>/);
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Documents<\/button>/);
  });
  it("is a disabled button, never a link, for a row without documents", () => {
    const html = wrap(<ReportTable rows={[row({ totals: totals({ docs: 0, ok: 0, failed: 0 }) })]} locale="en" perspective="self" documentsHref={href} onSelect={() => {}} />);
    expect(html).not.toContain("tab=documents");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Documents<\/button>/);
  });
});

describe("a report's fetch state", () => {
  const data = { own: row({ clientId: null, name: null }), clients: [], total: totals() };
  it("shows what loaded and clears an earlier failure", () => {
    expect(reportFetch({ data: null, failed: true }, { type: "loaded", data })).toEqual({ data, failed: false });
  });
  it("keeps the figures it has when a refetch of the same period fails", () => {
    expect(reportFetch({ data, failed: false }, { type: "failed" })).toEqual({ data, failed: false });
  });
  it("fails only when it has nothing to show", () => {
    expect(reportFetch({ data: null, failed: false }, { type: "failed" })).toEqual({ data: null, failed: true });
  });
  it("starts clean on a new period: old figures under a new period are wrong figures", () => {
    expect(reportFetch({ data, failed: true }, { type: "period" })).toEqual({ data: null, failed: false });
  });
});

describe("the period beside the page title", () => {
  /** The page header's markup: from the h1 to the end of the header's actions, before anything the page lists. */
  const header = (html: string) => html.slice(html.indexOf("<h1"), html.indexOf('data-slot="skeleton"'));
  it("sits in the admin overview's header, opposite the title", () => {
    const html = wrap(<ReportsOverview locale="en" title="Reports" description="Every owner." />);
    expect(header(html)).toContain(en.reports.period);
  });
  it("sits in an owner report's header when the report heads its page", () => {
    const html = wrap(<ReportPanel reportUrl="/r" docsUrl="/d" locale="en" perspective="other" header={{ title: "Owner report" }} />);
    expect(html).toMatch(/<h1[^>]*>Owner report<\/h1>/);
    expect(header(html)).toContain(en.reports.period);
  });
  it("is left to the page when the page holds the period", () => {
    const html = wrap(<ReportPanel reportUrl="/r" docsUrl="/d" locale="en" perspective="self" range={{ from: "2026-12-01", to: "2026-12-11" }} onRange={() => {}} />);
    expect(html).not.toContain(en.reports.period);
  });
});
