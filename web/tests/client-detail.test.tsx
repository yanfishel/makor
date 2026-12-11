import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { DirectionProvider } from "@/components/ui/direction";
import en from "@/messages/en.json";
import he from "@/messages/he.json";
import { ClientDetailView, type ClientDetailViewProps } from "@/components/clients/ClientDetailView";
import { PayerChip } from "@/components/clients/PayerChip";
import { ClientEditForm } from "@/components/clients/ClientHeader";
import { clientTabUrl, resolveClientTab } from "@/components/clients/client-tabs";
import { addKey, applyItem, canSaveEdit, createKeyAction, removeKeyAction, revokeKeyAction, saveAction, setKeyAction, type Call, type Detail } from "@/components/clients/client-detail-state";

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
    const d = applyItem(detail(), { ...detail(), name: "New", payer: "client", keyLast4: "1234", activeKeys: 1, keys: undefined } as never);
    expect(d).toMatchObject({ name: "New", payer: "client", keyLast4: "1234" });
    expect(d.keys).toHaveLength(1);
  });
  it("addKey puts the created key first and counts it", () => {
    const d = addKey(detail(), key("k2"));
    expect(d.keys.map((k) => k.id)).toEqual(["k2", "k1"]);
    expect(d.activeKeys).toBe(2);
  });
});

describe("actions apply the response and never refetch", () => {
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
  it("save, set key and remove key apply the item the server answers", async () => {
    const answered = { ...detail(), name: "Saved", keyLast4: "9876", payer: "client" };
    const { call, calls } = fake({ "PATCH /api/clients/c1": answered, "PUT /api/clients/c1/anthropic-key": answered, "DELETE /api/clients/c1/anthropic-key": { ...answered, keyLast4: null, payer: "server" } });
    expect((await saveAction(call, "c1", detail(), "Saved", "")).name).toBe("Saved");
    expect((await setKeyAction(call, "c1", detail(), " sk-ant-xyz ")).keyLast4).toBe("9876");
    expect((await removeKeyAction(call, "c1", detail())).keyLast4).toBeNull();
    expect(calls.every((c) => !c.startsWith("GET"))).toBe(true);
  });
  it("save sends the trimmed note", async () => {
    const sent: unknown[] = [];
    const call: Call = async (_u, init) => { sent.push(JSON.parse(String(init?.body))); return detail() as never; };
    await saveAction(call, "c1", detail(), " A ", "  hello ");
    expect(sent[0]).toEqual({ name: "A", note: "hello" });
  });
});

const props = (over: Partial<ClientDetailViewProps> = {}): ClientDetailViewProps => ({
  client: detail(), ownerLast4: null, report: <div data-testid="report-slot">REPORT</div>,
  tab: "report", onTab: () => {},
  name: "Acme", note: "", keyInput: "", keyName: "", fresh: null, error: null, editError: null, busy: false,
  editOpen: false, keyFormOpen: false, anthropicFormOpen: false,
  onEditOpen: () => {}, onKeyFormOpen: () => {}, onAnthropicFormOpen: () => {},
  onName: () => {}, onNote: () => {}, onKeyInput: () => {}, onKeyName: () => {},
  onSave: () => {}, onSetKey: () => {}, onRemoveKey: () => {}, onCreateKey: () => {}, onRevoke: () => {}, onDelete: () => {}, ...over,
});
const ltrWithoutLang = (html: string) => (html.match(/<[^>]*dir="ltr"[^>]*>/g) ?? []).filter((tag) => !tag.includes('lang="en"'));

describe("the tab in the address", () => {
  it("lands a known tab, and anything else on the report", () => {
    expect(resolveClientTab("keys")).toBe("keys");
    expect(resolveClientTab("anthropic")).toBe("anthropic");
    expect(resolveClientTab("report")).toBe("report");
    for (const v of [null, "", "x", "KEYS"]) expect(resolveClientTab(v)).toBe("report");
  });
});

describe("the address a tab writes", () => {
  it("keeps the path with its locale, names a tab, and leaves the report bare", () => {
    expect(clientTabUrl("/he/app/clients/c1", "keys")).toBe("/he/app/clients/c1?tab=keys");
    expect(clientTabUrl("/app/clients/c1", "anthropic")).toBe("/app/clients/c1?tab=anthropic");
    expect(clientTabUrl("/he/app/clients/c1", "report")).toBe("/he/app/clients/c1");
  });
});

describe("the edit dialog's Save", () => {
  it("needs a name and a change; spaces and a blank note are no change", () => {
    const c = detail({ name: "Demo", note: null });
    expect(canSaveEdit(c, "   ", "")).toBe(false);
    expect(canSaveEdit(c, "Demo", "")).toBe(false);
    expect(canSaveEdit(c, "  Demo  ", "   ")).toBe(false);
    expect(canSaveEdit(c, "Demo", "a note")).toBe(true);
    expect(canSaveEdit(c, "Demo 2", "")).toBe(true);
    expect(canSaveEdit(detail({ name: "Demo", note: "x" }), "Demo", "")).toBe(true);
  });
});

describe("ClientEditForm", () => {
  it("keeps what was typed and shows the error inside the form", () => {
    const html = wrap(<ClientEditForm client={detail()} name="Edited name" note="Edited note" error="The name must be 1 to 64 characters." busy={false} onName={() => {}} onNote={() => {}} onSubmit={() => {}} onCancel={() => {}} />);
    expect(html).toContain('value="Edited name"');
    expect(html).toContain(">Edited note</textarea>");
    expect(html).toContain("The name must be 1 to 64 characters.");
    expect(html).toMatch(/<form[\s\S]*The name must be[\s\S]*<\/form>/);
  });
  it("labels both fields visibly, in both languages, with the limits", () => {
    for (const [loc, m] of [["en", en], ["he", he]] as const) {
      const html = wrap(<ClientEditForm client={detail()} name="Acme" note="" error={null} busy={false} onName={() => {}} onNote={() => {}} onSubmit={() => {}} onCancel={() => {}} />, loc);
      expect(html).toContain(`>${m.clients.nameLabel}</label>`);
      expect(html).toContain(`>${m.clients.noteLabel}</label>`);
      expect(html).toMatch(/<input[^>]*maxLength="64"/);
      expect(html).toMatch(/<textarea[^>]*maxLength="500"/);
    }
  });
  it("cannot be cancelled while a save is in flight, so its failure has somewhere to show", () => {
    const html = wrap(<ClientEditForm client={detail()} name="New" note="" error={null} busy onName={() => {}} onNote={() => {}} onSubmit={() => {}} onCancel={() => {}} />);
    expect(html).toMatch(/<button[^>]*type="button"[^>]*disabled=""[^>]*>Cancel<\/button>/);
  });
  it("disables Save until something changed", () => {
    const html = wrap(<ClientEditForm client={detail({ name: "Acme" })} name="Acme" note="" error={null} busy={false} onName={() => {}} onNote={() => {}} onSubmit={() => {}} onCancel={() => {}} />);
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""/);
  });
});

describe("ClientDetailView", () => {
  it("heads the page with the client: its name, its note, both in their own direction", () => {
    const html = wrap(<ClientDetailView {...props({ client: detail({ name: "Demo Insurance", note: "הערה" }) })} />, "he");
    expect(html).toMatch(/<h1[^>]*dir="auto"[^>]*>Demo Insurance<\/h1>/);
    expect(html).toMatch(/<p[^>]*dir="auto"[^>]*>הערה<\/p>/);
  });
  it("sizes the note to its text, so a Latin note sits under the name on a Hebrew page instead of at the far side", () => {
    const html = wrap(<ClientDetailView {...props({ client: detail({ note: "a Latin note" }) })} />, "he");
    expect(html).toMatch(/<p[^>]*dir="auto"[^>]*class="[^"]*\bw-fit\b[^"]*"[^>]*>a Latin note<\/p>/);
  });
  it("leaves the note out when there is none, and offers Edit and More actions, never a loose Delete", () => {
    const html = wrap(<ClientDetailView {...props()} />);
    expect(html).not.toMatch(/<p[^>]*dir="auto"/);
    expect(html).toContain(`>${en.clients.edit}</button>`);
    expect(html).toContain(`aria-label="${en.clients.moreActions}"`);
    expect(html).not.toContain(en.clients.delete);
  });
  it("names the three tabs, the keys tab with its active count", () => {
    const html = wrap(<ClientDetailView {...props()} />);
    expect(html).toContain(">Report<");
    expect(html).toContain(">API keys (1)<");
    expect(html).toContain(">Anthropic key<");
  });
  it("shows the report on the report tab", () => {
    const html = wrap(<ClientDetailView {...props()} />);
    expect(html).toMatch(/data-state="active"[^>]*>[\s\S]*?REPORT/);
  });
  it("keeps the report mounted but hidden on another tab, and the shown-once token beside the keys", () => {
    const html = wrap(<ClientDetailView {...props({ tab: "keys", fresh: "ak_shown_once_token", error: "Could not do it" })} />);
    expect(html).toContain("ak_shown_once_token");
    expect(html).toContain("Could not do it");
    expect(html).toContain("key k1");
    expect(html).toMatch(/<div[^>]*data-state="inactive"[^>]*class="[^"]*data-\[state=inactive\]:hidden[^"]*"[^>]*>[\s\S]*?REPORT|<div[^>]*class="[^"]*data-\[state=inactive\]:hidden[^"]*"[^>]*data-state="inactive"[^>]*>[\s\S]*?REPORT/);
  });
  it("opens the key name only from New key, with a Cancel", () => {
    const closed = wrap(<ClientDetailView {...props({ tab: "keys" })} />);
    expect(closed).toContain(`>${en.clients.newKey}</button>`);
    expect(closed).not.toContain(en.keys.namePlaceholder);
    const open = wrap(<ClientDetailView {...props({ tab: "keys", keyFormOpen: true, keyName: "ci" })} />);
    expect(open).toContain(en.keys.namePlaceholder);
    expect(open).toContain('value="ci"');
    expect(open).toContain(`>${en.app.cancel}</button>`);
  });
  it("states the Anthropic key, opens its input from a button, and confirms a removal", () => {
    const closed = wrap(<ClientDetailView {...props({ tab: "anthropic", client: detail({ keyLast4: "abcd", payer: "client" }) })} />);
    expect(closed).toContain("Saved key ending in abcd");
    expect(closed).toContain(`>${en.clients.keyReplace}</button>`);
    expect(closed).not.toContain('type="password"');
    expect(closed).toMatch(/<button[^>]*aria-haspopup="dialog"[^>]*>Remove key<\/button>/);
    const fresh = wrap(<ClientDetailView {...props({ tab: "anthropic" })} />);
    expect(fresh).toContain(`>${en.clients.setKey}</button>`);
    expect(fresh).not.toContain(en.clients.keyRemove);
    const open = wrap(<ClientDetailView {...props({ tab: "anthropic", anthropicFormOpen: true })} />);
    expect(open).toContain('type="password"');
    expect(open).toContain(`>${en.app.cancel}</button>`);
  });
  it("renders every tab in Hebrew, every dir=ltr island with lang=en", () => {
    for (const tab of ["report", "keys", "anthropic"] as const) {
      const html = wrap(<ClientDetailView {...props({ tab, keyFormOpen: true, anthropicFormOpen: true, client: detail({ keyLast4: "abcd", payer: "client", keys: [key("k1", { lastUsedAt: "2026-12-02T10:00:00Z" })] }) })} />, "he");
      expect(html).toContain(he.clients.tabAnthropic);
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
