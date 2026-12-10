import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import en from "@/messages/en.json";
import he from "@/messages/he.json";
import { ClientDetailView, type ClientDetailViewProps } from "@/components/clients/ClientDetailView";
import { PayerChip } from "@/components/clients/PayerChip";
import { addKey, applyItem, createKeyAction, removeKeyAction, revokeKeyAction, saveAction, setKeyAction, type Call, type Detail } from "@/components/clients/client-detail-state";

const wrap = (el: ReactElement, locale: "en" | "he" = "en") =>
  renderToStaticMarkup(<NextIntlClientProvider locale={locale} messages={locale === "en" ? en : he} timeZone="UTC">{el}</NextIntlClientProvider>);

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
  client: detail(), ownerLast4: null, name: "Acme", note: "", keyInput: "", keyName: "", fresh: null, error: null, busy: false,
  onName: () => {}, onNote: () => {}, onKeyInput: () => {}, onKeyName: () => {},
  onSave: () => {}, onSetKey: () => {}, onRemoveKey: () => {}, onCreateKey: () => {}, onRevoke: () => {}, onDelete: () => {}, ...over,
});

describe("ClientDetailView", () => {
  it("shows the token shown once, with the client's keys, alongside an error", () => {
    const html = wrap(<ClientDetailView {...props({ fresh: "ak_shown_once_token", error: "Could not do it" })} />);
    expect(html).toContain("ak_shown_once_token");
    expect(html).toContain("Could not do it");
    expect(html).toContain("key k1");
  });
  it("keeps the edited, unsaved name and note in the inputs", () => {
    const html = wrap(<ClientDetailView {...props({ name: "Edited name", note: "Edited note" })} />);
    expect(html).toContain('value="Edited name"');
    expect(html).toContain('value="Edited note"');
  });
  it("labels the name and note inputs visibly, in both languages", () => {
    for (const [loc, m] of [["en", en], ["he", he]] as const) {
      const html = wrap(<ClientDetailView {...props()} />, loc);
      expect(html).toContain(`>${m.clients.nameLabel}</label>`);
      expect(html).toContain(`>${m.clients.noteLabel}</label>`);
      expect(html).toMatch(/<label[^>]*for="client-name"/);
      expect(html).toMatch(/<input[^>]*id="client-name"/);
    }
  });
  it("renders in Hebrew", () => {
    expect(wrap(<ClientDetailView {...props()} />, "he")).toContain(he.clients.details);
  });
  it("gives every dir=ltr island lang=en (Lightning CSS gates logical properties by :lang())", () => {
    const html = wrap(<ClientDetailView {...props({ client: detail({ keys: [key("k1", { lastUsedAt: "2026-12-02T10:00:00Z" })] }) })} />, "he");
    expect(html).toContain('dir="ltr"');
    expect((html.match(/<[^>]*dir="ltr"[^>]*>/g) ?? []).filter((tag) => !tag.includes('lang="en"'))).toEqual([]);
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
