import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { DirectionProvider } from "@/components/ui/direction";
import en from "@/messages/en.json";
import he from "@/messages/he.json";
import { ClientDetailView, type ClientDetailViewProps } from "@/components/clients/ClientDetailView";
import { PayerChip } from "@/components/clients/PayerChip";
import { ClientEditForm, type ClientEditFormProps } from "@/components/clients/ClientHeader";
import { clientTabUrl, resolveClientTab } from "@/components/clients/client-tabs";
import { addKey, applyItem, createKeyAction, revokeKeyAction, type Call, type Detail } from "@/components/clients/client-detail-state";

/** As the locale layout wraps a page: messages and the reading direction (Radix reads it from DirectionProvider). */
const wrap = (el: ReactElement, locale: "en" | "he" = "en") =>
  renderToStaticMarkup(<NextIntlClientProvider locale={locale} messages={locale === "en" ? en : he} timeZone="UTC"><DirectionProvider dir={locale === "he" ? "rtl" : "ltr"}>{el}</DirectionProvider></NextIntlClientProvider>);

const key = (id: string, over = {}) => ({ id, name: `key ${id}`, prefix: "ak_abcd", createdAt: "2026-12-01T10:00:00Z", lastUsedAt: null, revokedAt: null, ...over });
const detail = (over: Partial<Detail> = {}): Detail => ({
  id: "c1", name: "Acme", note: null, keyLast4: null, createdAt: "2026-12-01T10:00:00Z", updatedAt: "2026-12-01T10:00:00Z", deletedAt: null,
  payer: "server", activeKeys: 1, keys: [key("k1")], ...over,
});

/** A fake `api`: records every call, answers from `answers`, and refuses any GET (the reload the page must not make). */
function fake(answers: Record<string, unknown>) {
  const calls: string[] = [];
  const call: Call = async (url, init) => {
    const m = init?.method ?? "GET";
    calls.push(`${m} ${url}`);
    if (m === "GET") throw new Error("reload failed");
    return answers[`${m} ${url}`] as never;
  };
  return { call, calls };
}

describe("applying a mutation's response", () => {
  it("applyItem replaces the client's fields and keeps its keys", () => {
    const d = applyItem(detail(), { ...detail(), name: "Renamed" });
    expect(d.name).toBe("Renamed");
    expect(d.keys.map((k) => k.id)).toEqual(["k1"]);
  });
  it("addKey puts the created key first and counts it", () => {
    const d = addKey(detail(), key("k2"));
    expect(d.keys.map((k) => k.id)).toEqual(["k2", "k1"]);
    expect(d.activeKeys).toBe(2);
  });
});

describe("key actions apply the response and never refetch", () => {
  it("createKeyAction returns the token and the new detail without a GET", async () => {
    const { call, calls } = fake({ "POST /api/clients/c1/keys": { token: "ak_secret", key: key("k2") } });
    const out = await createKeyAction(call, "c1", detail(), "new");
    expect(out.token).toBe("ak_secret");
    expect(out.detail.keys.map((k) => k.id)).toEqual(["k2", "k1"]);
    expect(calls).toEqual(["POST /api/clients/c1/keys"]);
  });
  it("revokeKeyAction marks the key revoked and drops activeKeys, without a GET", async () => {
    const { call, calls } = fake({ "DELETE /api/clients/c1/keys/k1": {} });
    const d = await revokeKeyAction(call, "c1", detail(), "k1", new Date("2026-12-11T00:00:00Z"));
    expect(d.keys[0].revokedAt).toBe("2026-12-11T00:00:00.000Z");
    expect(d.activeKeys).toBe(0);
    expect(calls).toEqual(["DELETE /api/clients/c1/keys/k1"]);
  });
});

const props = (over: Partial<ClientDetailViewProps> = {}): ClientDetailViewProps => ({
  client: detail(), ownerLast4: null, period: <div>PERIOD</div>, report: <div>REPORT</div>, documents: <div>DOCUMENTS</div>,
  tab: "report", onTab: () => {}, keyName: "", fresh: null, error: null, busy: false, keyFormOpen: false,
  onKeyFormOpen: () => {}, onKeyName: () => {}, onCreateKey: () => {}, onRevoke: () => {}, onDelete: () => {}, ...over,
});
const form = (over: Partial<ClientEditFormProps> = {}): ClientEditFormProps => ({
  client: detail(), edit: { name: "Acme", note: "", keyInput: "", removeKey: false }, onEdit: () => {}, error: null, busy: false,
  submitLabel: "Save", onSubmit: () => {}, onCancel: () => {}, ...over,
});
const ltrWithoutLang = (html: string) => (html.match(/<[^>]*dir="ltr"[^>]*>/g) ?? []).filter((tag) => !tag.includes('lang="en"'));
const hiddenHolding = (html: string, text: string) => new RegExp(`<div[^>]*(data-state="inactive"[^>]*class="[^"]*data-\\[state=inactive\\]:hidden|class="[^"]*data-\\[state=inactive\\]:hidden[^"]*"[^>]*data-state="inactive")[^>]*>[\\s\\S]*?${text}`).test(html);

describe("the tab in the address", () => {
  it("lands a known tab, and anything else (the old Anthropic tab too) on the report", () => {
    expect(resolveClientTab("documents")).toBe("documents");
    expect(resolveClientTab("keys")).toBe("keys");
    for (const v of [null, "", "x", "anthropic"]) expect(resolveClientTab(v)).toBe("report");
  });
  it("writes the tab beside the period it was given, and leaves the report bare", () => {
    expect(clientTabUrl("/he/app/clients/c1", "?from=2026-12-01&to=2026-12-11", "documents")).toBe("/he/app/clients/c1?from=2026-12-01&to=2026-12-11&tab=documents");
    expect(clientTabUrl("/app/clients/c1", "?tab=documents&from=2026-12-01", "report")).toBe("/app/clients/c1?from=2026-12-01");
    expect(clientTabUrl("/app/clients/c1", "", "report")).toBe("/app/clients/c1");
  });
});

describe("ClientEditForm", () => {
  it("keeps what was typed and shows the error inside the form", () => {
    const html = wrap(<ClientEditForm {...form({ edit: { name: "Edited name", note: "Edited note", keyInput: "", removeKey: false }, error: "Anthropic rejected this key." })} />);
    expect(html).toContain('value="Edited name"');
    expect(html).toContain(">Edited note</textarea>");
    expect(html).toMatch(/<form[\s\S]*Anthropic rejected this key\.[\s\S]*<\/form>/);
  });
  it("labels name, note and the client's key, in both languages, with the limits", () => {
    for (const [loc, m] of [["en", en], ["he", he]] as const) {
      const html = wrap(<ClientEditForm {...form()} />, loc);
      expect(html).toContain(`>${m.clients.nameLabel}</label>`);
      expect(html).toContain(`>${m.clients.noteLabel}</label>`);
      expect(html).toContain(`>${m.clients.keyLabel.replace(/'/g, "&#x27;")}</label>`);
      expect(html).toMatch(/<input[^>]*maxLength="64"/);
      expect(html).toMatch(/<textarea[^>]*maxLength="500"/);
      expect(html).toMatch(/<input[^>]*type="password"[^>]*id="client-key"|<input[^>]*id="client-key"[^>]*type="password"/);
      expect(html).toMatch(/<input[^>]*id="client-key"[^>]*autoComplete="new-password"/);
      expect(ltrWithoutLang(html)).toEqual([]);
    }
  });
  it("names a saved key and offers to remove it; marked, it says so and offers Undo", () => {
    const saved = wrap(<ClientEditForm {...form({ client: detail({ keyLast4: "abcd" }) })} />);
    expect(saved).toContain("Saved key ending in abcd");
    expect(saved).toContain(`>${en.clients.keyRemove}</button>`);
    const marked = wrap(<ClientEditForm {...form({ client: detail({ keyLast4: "abcd" }), edit: { name: "Acme", note: "", keyInput: "", removeKey: true } })} />);
    expect(marked).toContain(en.clients.keyWillRemove);
    expect(marked).toContain(`>${en.clients.keyUndo}</button>`);
    expect(wrap(<ClientEditForm {...form()} />)).not.toContain("Saved key");
  });
  it("cannot be cancelled while a save is in flight, so its failure has somewhere to show", () => {
    expect(wrap(<ClientEditForm {...form({ busy: true })} />)).toMatch(/<button[^>]*type="button"[^>]*disabled=""[^>]*>Cancel<\/button>/);
  });
  it("disables its submit until something changed, and names it as asked", () => {
    expect(wrap(<ClientEditForm {...form()} />)).toMatch(/<button[^>]*type="submit"[^>]*disabled=""[^>]*>Save<\/button>/);
    expect(wrap(<ClientEditForm {...form({ submitLabel: "Create client", client: { name: "", note: null, keyLast4: null }, edit: { name: "New", note: "", keyInput: "", removeKey: false } })} />)).toMatch(/<button[^>]*type="submit"(?![^>]*disabled)[^>]*>Create client<\/button>/);
  });
});

describe("ClientDetailView", () => {
  it("heads the page with the client: its name and note in their own direction, the note sized to its text", () => {
    const html = wrap(<ClientDetailView {...props({ client: detail({ name: "Demo Insurance", note: "הערה" }) })} />, "he");
    expect(html).toMatch(/<h1[^>]*dir="auto"[^>]*>Demo Insurance<\/h1>/);
    expect(html).toMatch(/<p[^>]*dir="auto"[^>]*class="[^"]*\bw-fit\b[^"]*"[^>]*>הערה<\/p>/);
  });
  it("edits nowhere on the page, and deletes from a button of its own at the bottom", () => {
    const html = wrap(<ClientDetailView {...props()} />);
    expect(html).not.toMatch(/<p[^>]*dir="auto"/);
    expect(html).not.toContain(`>${en.clients.edit}</button>`);
    expect(html).not.toContain("More actions");
    expect(html).toMatch(/>Delete client<\/button><\/div><\/div>$/);
  });
  it("names three tabs — report, documents, API keys with the active count — and no Anthropic tab", () => {
    const html = wrap(<ClientDetailView {...props()} />);
    expect(html).toContain(">Report<");
    expect(html).toContain(">Documents<");
    expect(html).toContain(">API keys (1)<");
    expect(html).not.toContain("Anthropic key");
  });
  it("puts the period in the header, opposite the name, and the report on the report tab", () => {
    const html = wrap(<ClientDetailView {...props()} />);
    expect(html).toMatch(/<\/h1>[\s\S]*PERIOD[\s\S]*role="tablist"/);
    expect(html).toMatch(/<div[^>]*data-slot="client-header"[\s\S]*PERIOD/);
    expect(html).toMatch(/data-state="active"[^>]*>[\s\S]*?REPORT/);
  });
  it("keeps the report and the documents mounted but hidden on the keys tab, with the shown-once token there and no period", () => {
    const html = wrap(<ClientDetailView {...props({ tab: "keys", fresh: "ak_shown_once_token", error: "Could not do it" })} />);
    expect(html).not.toContain("PERIOD");
    expect(html).toContain("ak_shown_once_token");
    expect(html).toContain("Could not do it");
    expect(hiddenHolding(html, "REPORT")).toBe(true);
    expect(hiddenHolding(html, "DOCUMENTS")).toBe(true);
  });
  it("lists a client's active keys, the revoked behind a Show revoked link with their count", () => {
    const html = wrap(<ClientDetailView {...props({ tab: "keys", client: detail({ keys: [key("k1"), key("k2", { name: "old key", revokedAt: "2026-12-05T00:00:00Z" })] }) })} />);
    expect(html).toContain("key k1");
    expect(html).not.toContain("old key");
    expect(html).toContain(`>${en.clients.showRevoked.replace("{n}", "1")}</button>`);
    expect(wrap(<ClientDetailView {...props({ tab: "keys", client: detail({ keys: [key("k1")] }) })} />)).not.toContain(en.clients.showRevoked.split(" (")[0]);
  });
  it("says a client has no active keys when every one is revoked", () => {
    const html = wrap(<ClientDetailView {...props({ tab: "keys", client: detail({ keys: [key("k2", { revokedAt: "2026-12-05T00:00:00Z" })] }) })} />);
    expect(html).toContain(en.clients.noActiveKeys);
  });
  it("opens the key name only from New key, with a Cancel", () => {
    const closed = wrap(<ClientDetailView {...props({ tab: "keys" })} />);
    expect(closed).toContain(`>${en.clients.newKey}</button>`);
    expect(closed).not.toContain(en.keys.namePlaceholder);
    const open = wrap(<ClientDetailView {...props({ tab: "keys", keyFormOpen: true, keyName: "ci" })} />);
    expect(open).toContain('value="ci"');
    expect(open).toContain(`>${en.app.cancel}</button>`);
  });
  it("renders every tab in Hebrew, every dir=ltr island with lang=en", () => {
    for (const tab of ["report", "documents", "keys"] as const) {
      const html = wrap(<ClientDetailView {...props({ tab, keyFormOpen: true, client: detail({ keyLast4: "abcd", payer: "client", keys: [key("k1", { lastUsedAt: "2026-12-02T10:00:00Z" })] }) })} />, "he");
      expect(html).toContain(he.clients.tabDocuments);
      expect(ltrWithoutLang(html)).toEqual([]);
    }
  });
});

describe("PayerChip's last four", () => {
  it("sets the last four in an LTR English island inside the chip", () => {
    const html = wrap(<PayerChip payer="client" clientLast4="1234" ownerLast4={null} />, "he");
    expect(html).toContain(he.clients.payer.client);
    expect(html).toMatch(/<bdi[^>]*dir="ltr"[^>]*lang="en"[^>]*>…1234<\/bdi>|<bdi[^>]*lang="en"[^>]*dir="ltr"[^>]*>…1234<\/bdi>/);
    expect(html).not.toContain("{last4}");
  });
  it("draws no dangling ellipsis without a last four", () => {
    const html = wrap(<PayerChip payer="owner" clientLast4={null} ownerLast4={null} />);
    expect(html).not.toContain("…");
    expect(html).toContain("Your key");
  });
});
