import { describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import { TooltipProvider } from "@/components/ui/tooltip";
import en from "@/messages/en.json";
import { openerFocus } from "@/components/focus-return";
import { periodSearch, rangeFromSearch } from "@/components/reports/period";
import { stickyScope, ReportPanel } from "@/components/reports/ReportPanel";
import { ReportTable } from "@/components/reports/ReportTable";
import { clientTiles } from "@/components/reports/ClientReport";
import { StatTiles } from "@/components/StatTiles";
import { SHEET_SIDES } from "@/components/ui/sheet";
import { ClientsTable } from "@/components/clients/ClientsPanel";
import { KeysView, type KeysViewProps } from "@/components/KeysPanel";
import { dropUnknownClient } from "@/lib/document-filters";
import { leafLabel } from "@/components/app/AppTopbar";
import type { ReportRow, Totals } from "@/lib/reports";

const wrap = (el: ReactElement) => renderToStaticMarkup(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><TooltipProvider>{el}</TooltipProvider></NextIntlClientProvider>);
const totals = (over: Partial<Totals> = {}): Totals => ({ docs: 1, ok: 1, failed: 0, pending: 0, tokensIn: 1, tokensOut: 1, tokensCached: 0, costUsd: null, unpriced: 0, byPayer: {}, ...over });
const row = (over: Partial<ReportRow> = {}): ReportRow => ({ clientId: "c1", name: "Acme Ltd", deleted: false, totals: totals(), lastDocumentAt: null, ...over });

describe("returning focus to a dialog's opener", () => {
  const el = (connected = true) => ({ isConnected: connected, focus: vi.fn() });
  it("refocuses the element that was focused when the dialog opened", () => {
    const f = openerFocus(); const opener = el(); const e = { preventDefault: vi.fn() };
    f.remember(opener as unknown as Element); f.restore(e);
    expect(opener.focus).toHaveBeenCalled(); expect(e.preventDefault).toHaveBeenCalled();
  });
  it("takes a menu item's opener to be the menu's trigger, which outlives the menu", () => {
    const trigger = el();
    const item = { isConnected: true, focus: vi.fn(), closest: () => ({ getAttribute: () => "trigger-1" }), ownerDocument: { getElementById: (id: string) => (id === "trigger-1" ? trigger : null) } };
    const f = openerFocus(); const e = { preventDefault: vi.fn() };
    f.remember(item as unknown as Element); f.restore(e);
    expect(trigger.focus).toHaveBeenCalled(); expect(item.focus).not.toHaveBeenCalled();
  });
  it("skips an opener that is disabled by then (a delete still running)", () => {
    const disabled = { ...el(), matches: (q: string) => q === ":disabled" };
    const f = openerFocus(); const e = { preventDefault: vi.fn() };
    f.remember(disabled as unknown as Element); f.restore(e);
    expect(disabled.focus).not.toHaveBeenCalled(); expect(e.preventDefault).not.toHaveBeenCalled();
  });
  it("leaves the default when the opener is gone (a menu item that unmounted) or was never seen", () => {
    const f = openerFocus(); const gone = el(false); const e = { preventDefault: vi.fn() };
    f.remember(gone as unknown as Element); f.restore(e);
    expect(gone.focus).not.toHaveBeenCalled(); expect(e.preventDefault).not.toHaveBeenCalled();
    const g = openerFocus(); const e2 = { preventDefault: vi.fn() }; g.restore(e2);
    expect(e2.preventDefault).not.toHaveBeenCalled();
  });
});

describe("the cached-tokens hint", () => {
  it("groups its digits as the tiles do", () => {
    const t = createTranslator({ locale: "en", messages: en, namespace: "reports" }) as unknown as Parameters<typeof clientTiles>[2];
    expect(wrap(<StatTiles tiles={clientTiles(row({ totals: totals({ tokensCached: 1234567 }) }), "en", t)} />)).toContain("1,234,567 cached");
  });
});

describe("the client page's period in the address", () => {
  it("writes the range beside the other parameters, an open side as empty", () => {
    expect(periodSearch("?tab=documents", { from: "2026-12-01", to: "2026-12-11" })).toBe("?tab=documents&from=2026-12-01&to=2026-12-11");
    expect(periodSearch("?from=2026-11-01&to=2026-11-30", {})).toBe("?from=&to=");
  });
  it("treats an open range starting in the future as malformed, not as a period the report would refuse", () => {
    const now = new Date(2026, 11, 11);
    expect(rangeFromSearch(new URLSearchParams("from=2099-01-01&to="), now)).toEqual({ from: "2026-12-01", to: "2026-12-11" });
  });
  it("reads an all-time range back as all time", () => {
    expect(rangeFromSearch(new URLSearchParams("from=&to="))).toEqual({});
    expect(rangeFromSearch(new URLSearchParams("from=2026-12-01&to="))).toEqual({ from: "2026-12-01" });
  });
});

describe("the side sheet while it closes", () => {
  it("keeps the last scope it showed", () => {
    expect(stickyScope("c1", null)).toBe("c1");
    expect(stickyScope(null, "c1")).toBe("c1");
    expect(stickyScope("c2", "c1")).toBe("c2");
  });
});

describe("a sheet's border", () => {
  it("sits on the inner edge, physical as the side is, in either reading direction", () => {
    expect(SHEET_SIDES).toContain("data-[side=left]:border-r");
    expect(SHEET_SIDES).toContain("data-[side=right]:border-l");
    expect(SHEET_SIDES).not.toMatch(/border-[se]\b/);
  });
});

describe("the clients list while a change is in flight", () => {
  it("disables each row's actions", () => {
    const html = wrap(<ClientsTable clients={[{ id: "c1", name: "Acme Ltd", note: null, keyLast4: null, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", deletedAt: null, payer: "server", activeKeys: 0 }]} ownerLast4={null} onEdit={() => {}} onDelete={() => {}} busy />);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Edit Acme Ltd"|<button[^>]*aria-label="Edit Acme Ltd"[^>]*disabled=""/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="More actions for Acme Ltd"|<button[^>]*aria-label="More actions for Acme Ltd"[^>]*disabled=""/);
  });
});

describe("the shown-once key", () => {
  const view = (over: Partial<KeysViewProps>): KeysViewProps => ({ keys: [], clients: [], query: { client: "", status: "active", page: 1 }, onQuery: () => {}, fresh: null, error: null, onNew: () => {}, onRevoke: () => {}, ...over });
  it("says whose it is: a client's, the owner's own, or plainly for a user", () => {
    expect(wrap(<KeysView {...view({ fresh: { token: "ak_x", for: "Acme Ltd" } })} />)).toContain(en.keys.shownOnceFor.replace("{name}", "Acme Ltd"));
    expect(wrap(<KeysView {...view({ fresh: { token: "ak_x", for: null } })} />)).toContain(en.keys.shownOnceOwn);
    expect(wrap(<KeysView {...view({ clients: null, fresh: { token: "ak_x", for: null } })} />)).toContain(en.keys.shownOnce);
  });
});

describe("an unknown client in the documents address", () => {
  it("is dropped, so the filter and the list agree", () => {
    expect(dropUnknownClient({ client: "zz", family: "cheque" }, ["c1"])).toEqual({ family: "cheque" });
    expect(dropUnknownClient({ client: "c1" }, ["c1"])).toEqual({ client: "c1" });
    expect(dropUnknownClient({ client: "own" }, [])).toEqual({ client: "own" });
  });
});

describe("an owner report's header", () => {
  it("leaves the same space under the header as the other pages", () => {
    expect(wrap(<ReportPanel reportUrl="/r" docsUrl="/d" locale="en" perspective="other" header={{ title: "Owner report" }} />)).toMatch(/^<div class="space-y-6"/);
  });
});

describe("the report table's client names", () => {
  it("read in their own direction", () => {
    expect(wrap(<ReportTable rows={[row(), row({ clientId: "c2", name: "Gone Ltd", deleted: true })]} locale="en" perspective="self" linkClients />)).toMatch(/<a[^>]*dir="auto"[^>]*>Acme Ltd<\/a>/);
    expect(wrap(<ReportTable rows={[row({ clientId: "c2", name: "Gone Ltd", deleted: true })]} locale="en" perspective="self" />)).toMatch(/<span[^>]*dir="auto"[^>]*>Gone Ltd<\/span>/);
  });
});

describe("the breadcrumb's last item", () => {
  const labels = { documentTitle: "Stored result", clientTitle: "Client", reportTitle: "Report" };
  it("names the client once its page knows it, the generic title before", () => {
    expect(leafLabel("/app/clients/c1", labels, "Acme Ltd")).toBe("Acme Ltd");
    expect(leafLabel("/app/clients/c1", labels, null)).toBe("Client");
    expect(leafLabel("/app/documents/d1", labels, "Acme Ltd")).toBe("Stored result");
    expect(leafLabel("/app/clients", labels, "Acme Ltd")).toBeNull();
  });
  it("names the owner on the admin's report of one owner, the generic title before", () => {
    expect(leafLabel("/app/reports/user_1", labels, "manager@example.com")).toBe("manager@example.com");
    expect(leafLabel("/app/reports/user_1", labels, null)).toBe("Report");
    expect(leafLabel("/app/reports", labels, "manager@example.com")).toBeNull();
  });
});
