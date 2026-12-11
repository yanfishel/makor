import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { DirectionProvider } from "@/components/ui/direction";
import en from "@/messages/en.json";
import he from "@/messages/he.json";
import { KeyCreateForm, KeysView, type KeysViewProps } from "@/components/KeysPanel";
import { canCreateKey, filterKeys, keyErrorKey, keyRevokeUrl, keysPage, keysUrl, parseKeysQuery, targetForFilter } from "@/components/keys-state";
import type { OwnerKeyMeta } from "@/lib/api-keys";

const wrap = (el: ReactElement, locale: "en" | "he" = "en") =>
  renderToStaticMarkup(<NextIntlClientProvider locale={locale} messages={locale === "en" ? en : he} timeZone="UTC"><DirectionProvider dir={locale === "he" ? "rtl" : "ltr"}>{el}</DirectionProvider></NextIntlClientProvider>);
const key = (over: Partial<OwnerKeyMeta> = {}): OwnerKeyMeta => ({ id: "k1", name: "ci", prefix: "ak_abcd", createdAt: "2026-12-01T10:00:00Z", lastUsedAt: null, revokedAt: null, clientId: null, clientName: null, clientDeleted: false, ...over });
const keys = [key({ id: "own", name: "mine" }), key({ id: "a", name: "acme ci", clientId: "c1", clientName: "Acme Ltd" }), key({ id: "g", name: "gone ci", clientId: "c2", clientName: "Gone Ltd", clientDeleted: true, revokedAt: "2026-12-05T00:00:00Z" })];
const clients = [{ id: "c1", name: "Acme Ltd" }];

describe("the key list's filter", () => {
  it("shows the active keys by default; revoked or all on request; by client too", () => {
    expect(filterKeys(keys, { client: "", status: "active" }).map((k) => k.id)).toEqual(["own", "a"]);
    expect(filterKeys(keys, { client: "", status: "revoked" }).map((k) => k.id)).toEqual(["g"]);
    expect(filterKeys(keys, { client: "", status: "all" }).map((k) => k.id)).toEqual(["own", "a", "g"]);
    expect(filterKeys(keys, { client: "own", status: "all" }).map((k) => k.id)).toEqual(["own"]);
    expect(filterKeys(keys, { client: "c1", status: "active" }).map((k) => k.id)).toEqual(["a"]);
  });
  it("preselects the dialog's choice from it: a client, yourself for own keys, nothing for all", () => {
    expect(targetForFilter("c1", clients)).toBe("c1");
    expect(targetForFilter("own", clients)).toBe("self");
    expect(targetForFilter("", clients)).toBe("");
    expect(targetForFilter("c2", clients)).toBe(""); // a deleted client takes no new keys
  });
});

describe("the key list's address", () => {
  it("reads client, status and page, an unknown status as the default", () => {
    expect(parseKeysQuery(new URLSearchParams("client=c1&status=revoked&page=2"))).toEqual({ client: "c1", status: "revoked", page: 2 });
    expect(parseKeysQuery(new URLSearchParams(""))).toEqual({ client: "", status: "active", page: 1 });
    expect(parseKeysQuery(new URLSearchParams("status=weird&page=-3"))).toEqual({ client: "", status: "active", page: 1 });
  });
  it("writes only what differs from the default", () => {
    expect(keysUrl("/he/app/keys", { client: "", status: "active", page: 1 })).toBe("/he/app/keys");
    expect(keysUrl("/app/keys", { client: "c1", status: "all", page: 3 })).toBe("/app/keys?client=c1&status=all&page=3");
  });
  it("cuts a page of twenty, never past the last", () => {
    const many = Array.from({ length: 45 }, (_, i) => key({ id: `k${i}` }));
    expect(keysPage(many, 1).map((k) => k.id)).toEqual(many.slice(0, 20).map((k) => k.id));
    expect(keysPage(many, 3).map((k) => k.id)).toEqual(["k40", "k41", "k42", "k43", "k44"]);
    expect(keysPage(many, 9).map((k) => k.id)).toEqual(["k40", "k41", "k42", "k43", "k44"]);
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
  it("words the key limit for whoever the key was for", () => {
    expect(keyErrorKey("KEY_LIMIT", "self")).toBe("keys.errors.KEY_LIMIT");
    expect(keyErrorKey("KEY_LIMIT", "c1")).toBe("clients.errors.KEY_LIMIT");
    expect(keyErrorKey("INVALID_NAME", "c1")).toBe("keys.errors.INVALID_NAME");
    expect(keyErrorKey("BOOM", "self")).toBeNull();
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
  keys, clients, query: { client: "", status: "active", page: 1 }, onQuery: () => {}, fresh: null, error: null, onNew: () => {}, onRevoke: () => {}, ...over,
});

describe("KeysView", () => {
  it("heads the page with New key and names each key's client second", () => {
    const html = wrap(<KeysView {...view({ query: { client: "", status: "all", page: 1 } })} />);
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
    const html = wrap(<KeysView {...view({ query: { client: "c1", status: "active", page: 1 } })} />);
    expect(html).toMatch(/<select[^>]*name="client"/);
    expect(html).toContain(`<option value="own">${en.keys.ownKeys}</option>`);
    expect(html).toContain('<option value="c1" selected="">Acme Ltd</option>');
    expect(html).toContain(`<option value="c2">Gone Ltd (${en.reports.deletedClient})</option>`);
    expect(html).toContain("acme ci");
    expect(html).not.toContain(">mine<");
  });
  it("sets the header's code in code, never as raw backticks", () => {
    const html = wrap(<KeysView {...view()} />);
    expect(html).toMatch(/<code[^>]*dir="ltr"[^>]*lang="en"[^>]*>Authorization: Bearer ak_…<\/code>/);
    expect(html).not.toContain("`");
  });
  it("offers New key only once the list has loaded — before that, owner or user is unknown", () => {
    expect(wrap(<KeysView {...view({ keys: null, clients: null })} />)).toMatch(/<button[^>]*disabled=""[^>]*>[\s\S]*?New key<\/button>/);
    expect(wrap(<KeysView {...view()} />)).not.toMatch(/<button[^>]*disabled=""[^>]*>[\s\S]*?New key<\/button>/);
  });
  it("ignores a client in the address for a user, who has no client filter to clear it", () => {
    const html = wrap(<KeysView {...view({ keys: [key({ name: "mine" })], clients: null, query: { client: "c1", status: "active", page: 1 } })} />);
    expect(html).toContain(">mine<");
  });
  it("says nothing matches a filter, rather than that there are no keys", () => {
    const html = wrap(<KeysView {...view({ query: { client: "c1", status: "revoked", page: 1 } })} />);
    expect(html).toContain(en.keys.noMatch);
    expect(html).not.toContain(en.keys.empty);
  });
  it("filters by status, the active keys by default, hiding the revoked", () => {
    const html = wrap(<KeysView {...view()} />);
    expect(html).toMatch(/<select[^>]*name="status"/);
    expect(html).toContain(`<option value="active" selected="">${en.keys.statusActive}</option>`);
    expect(html).toContain(`<option value="revoked">${en.keys.statusRevoked}</option>`);
    expect(html).not.toContain("gone ci");
  });
  it("pages a long list by twenty", () => {
    const many = Array.from({ length: 25 }, (_, i) => key({ id: `k${i}`, name: `key-${i}` }));
    const first = wrap(<KeysView {...view({ keys: many })} />);
    expect(first).toContain(">key-19<");
    expect(first).not.toContain(">key-20<");
    expect(first).toContain("page 1 of 2");
    expect(wrap(<KeysView {...view({ keys: many, query: { client: "", status: "active", page: 2 } })} />)).toContain(">key-24<");
  });
  it("gives a user the status filter but neither the client column nor its filter", () => {
    const html = wrap(<KeysView {...view({ keys: [key({ name: "mine" })], clients: null })} />);
    expect(html).toMatch(/<select[^>]*name="status"/);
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
