import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { DirectionProvider } from "@/components/ui/direction";
import en from "@/messages/en.json";
import he from "@/messages/he.json";
import { KeyCreateForm, KeysView, type KeysViewProps } from "@/components/KeysPanel";
import { canCreateKey, filterKeys, keyRevokeUrl, targetForFilter } from "@/components/keys-state";
import type { OwnerKeyMeta } from "@/lib/api-keys";

const wrap = (el: ReactElement, locale: "en" | "he" = "en") =>
  renderToStaticMarkup(<NextIntlClientProvider locale={locale} messages={locale === "en" ? en : he} timeZone="UTC"><DirectionProvider dir={locale === "he" ? "rtl" : "ltr"}>{el}</DirectionProvider></NextIntlClientProvider>);
const key = (over: Partial<OwnerKeyMeta> = {}): OwnerKeyMeta => ({ id: "k1", name: "ci", prefix: "ak_abcd", createdAt: "2026-12-01T10:00:00Z", lastUsedAt: null, revokedAt: null, clientId: null, clientName: null, clientDeleted: false, ...over });
const keys = [key({ id: "own", name: "mine" }), key({ id: "a", name: "acme ci", clientId: "c1", clientName: "Acme Ltd" }), key({ id: "g", name: "gone ci", clientId: "c2", clientName: "Gone Ltd", clientDeleted: true, revokedAt: "2026-12-05T00:00:00Z" })];
const clients = [{ id: "c1", name: "Acme Ltd" }];

describe("the key list's filter", () => {
  it("keeps all, own keys, or one client's", () => {
    expect(filterKeys(keys, "").map((k) => k.id)).toEqual(["own", "a", "g"]);
    expect(filterKeys(keys, "own").map((k) => k.id)).toEqual(["own"]);
    expect(filterKeys(keys, "c1").map((k) => k.id)).toEqual(["a"]);
  });
  it("preselects the dialog's choice from it: a client, yourself for own keys, nothing for all", () => {
    expect(targetForFilter("c1", clients)).toBe("c1");
    expect(targetForFilter("own", clients)).toBe("self");
    expect(targetForFilter("", clients)).toBe("");
    expect(targetForFilter("c2", clients)).toBe(""); // a deleted client takes no new keys
  });
});

describe("creating a key", () => {
  it("needs a name, and an owner's explicit choice of who uses it", () => {
    expect(canCreateKey("ci", "", false)).toBe(true);
    expect(canCreateKey("  ", "", false)).toBe(false);
    expect(canCreateKey("ci", "", true)).toBe(false);
    expect(canCreateKey("ci", "self", true)).toBe(true);
    expect(canCreateKey("ci", "c1", true)).toBe(true);
  });
  it("revokes through the route of the key's own scope", () => {
    expect(keyRevokeUrl(key({ id: "own" }))).toBe("/api/keys/own");
    expect(keyRevokeUrl(key({ id: "a", clientId: "c1" }))).toBe("/api/clients/c1/keys/a");
  });
});

const form = (over: Partial<Parameters<typeof KeyCreateForm>[0]> = {}) => ({ clients, name: "", target: "" as const, error: null, busy: false, onName: () => {}, onTarget: () => {}, onSubmit: () => {}, onCancel: () => {}, ...over });

describe("KeyCreateForm", () => {
  it("asks an owner who uses the key, with nothing chosen and Create locked", () => {
    const html = wrap(<KeyCreateForm {...form({ name: "ci" })} />);
    expect(html).toMatch(/<select[^>]*name="target"/);
    expect(html).toContain(`<option value="" disabled="" selected="">${en.keys.forPlaceholder}</option>`);
    expect(html).toContain(`<option value="self">${en.keys.forSelf}</option>`);
    expect(html).toContain('<option value="c1">Acme Ltd</option>');
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""/);
  });
  it("warns when the key is for yourself, and says what a client's key reads", () => {
    expect(wrap(<KeyCreateForm {...form({ name: "ci", target: "self" })} />)).toContain(en.keys.selfWarning);
    const forClient = wrap(<KeyCreateForm {...form({ name: "ci", target: "c1" })} />);
    expect(forClient).toContain(en.keys.clientHint.replace(/'/g, "&#x27;"));
    expect(forClient).not.toContain(en.keys.selfWarning);
  });
  it("treats an answer without a client list as a user's, never as an owner's with no clients", () => {
    const html = wrap(<KeyCreateForm {...form({ clients: undefined as unknown as null, name: "ci" })} />);
    expect(html).not.toContain('name="target"');
  });
  it("asks a user only for the name", () => {
    const html = wrap(<KeyCreateForm {...form({ clients: null, name: "ci" })} />);
    expect(html).not.toContain('name="target"');
    expect(html).not.toMatch(/<button[^>]*type="submit"[^>]*disabled=""/);
  });
});

const view = (over: Partial<KeysViewProps> = {}): KeysViewProps => ({
  keys, clients, filter: "", onFilter: () => {}, fresh: null, error: null, onNew: () => {}, onRevoke: () => {}, ...over,
});

describe("KeysView", () => {
  it("heads the page with New key and names each key's client second", () => {
    const html = wrap(<KeysView {...view()} />);
    expect(html).toMatch(/<h1[^>]*>API keys<\/h1>/);
    expect(html).toContain(`>${en.keys.new}</button>`);
    const th = (label: string) => html.search(new RegExp(`<th[^>]*>${label}</th>`));
    expect(th(en.keys.colClient)).toBeGreaterThan(th(en.keys.colName));
    expect(th(en.keys.colClient)).toBeLessThan(th(en.keys.colPrefix));
    expect(html).toContain(en.keys.ownKey);
    expect(html).toMatch(/<span[^>]*dir="auto"[^>]*>Acme Ltd<\/span>/);
    expect(html).toContain(en.reports.deletedClient);
  });
  it("filters by client, offering own keys, the live clients and the deleted ones still listed", () => {
    const html = wrap(<KeysView {...view({ filter: "c1" })} />);
    expect(html).toMatch(/<select[^>]*name="client"/);
    expect(html).toContain(`<option value="own">${en.keys.ownKeys}</option>`);
    expect(html).toContain('<option value="c1" selected="">Acme Ltd</option>');
    expect(html).toContain(`<option value="c2">Gone Ltd (${en.reports.deletedClient})</option>`);
    expect(html).toContain("acme ci");
    expect(html).not.toContain(">mine<");
  });
  it("shows a user their own keys with neither the client column nor the filter", () => {
    const html = wrap(<KeysView {...view({ keys: [key({ name: "mine" })], clients: null })} />);
    expect(html).not.toContain(`>${en.keys.colClient}<`);
    expect(html).not.toContain('name="client"');
  });
  it("shows no client column for an answer without a client list", () => {
    expect(wrap(<KeysView {...view({ clients: undefined as unknown as null })} />)).not.toContain('name="client"');
  });
  it("renders in Hebrew with every dir=ltr island in lang=en", () => {
    const html = wrap(<KeysView {...view()} />, "he");
    expect((html.match(/<[^>]*dir="ltr"[^>]*>/g) ?? []).filter((t) => !t.includes('lang="en"'))).toEqual([]);
  });
});
