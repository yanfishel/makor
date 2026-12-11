import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/client-api";
import { applyClientEdit, canSaveEdit, createClientAction, submitClientDialog, type Call, type ClientEdit } from "@/components/clients/client-detail-state";
import type { ClientListItem } from "@/components/clients/ClientsPanel";

const item = (over: Partial<ClientListItem> = {}): ClientListItem => ({
  id: "c1", name: "Demo", note: null, keyLast4: null, createdAt: "2026-12-01T10:00:00Z", updatedAt: "2026-12-01T10:00:00Z", deletedAt: null, payer: "server", activeKeys: 1, ...over,
});
const edit = (over: Partial<ClientEdit> = {}): ClientEdit => ({ name: "Demo", note: "", keyInput: "", removeKey: false, ...over });

/** A fake `api`: records `METHOD url body`, answers from `answers`, throws an ApiError for an answer that is one. */
function fake(answers: Record<string, unknown>) {
  const calls: string[] = [];
  const call: Call = async (url, init) => {
    const m = init?.method ?? "GET";
    calls.push(`${m} ${url}${init?.body ? ` ${String(init.body)}` : ""}`);
    const a = answers[`${m} ${url}`];
    if (a instanceof Error) throw a;
    return a as never;
  };
  return { call, calls };
}

describe("the client dialog's Save", () => {
  it("needs a name, and a change to the name, the note or the key", () => {
    const saved = item({ keyLast4: "abcd" });
    expect(canSaveEdit(saved, edit({ name: "  " }))).toBe(false);
    expect(canSaveEdit(saved, edit())).toBe(false);
    expect(canSaveEdit(saved, edit({ name: " Demo ", note: "  " }))).toBe(false);
    expect(canSaveEdit(saved, edit({ note: "x" }))).toBe(true);
    expect(canSaveEdit(saved, edit({ keyInput: "  " }))).toBe(false);
    expect(canSaveEdit(saved, edit({ keyInput: "sk-ant-x" }))).toBe(true);
    expect(canSaveEdit(saved, edit({ removeKey: true }))).toBe(true);
    expect(canSaveEdit(item(), edit({ removeKey: true }))).toBe(false);
  });
});

describe("applying a client edit", () => {
  it("sends nothing when nothing changed", async () => {
    const { call, calls } = fake({});
    expect(await applyClientEdit(call, item(), edit())).toEqual({ item: item(), failure: null });
    expect(calls).toEqual([]);
  });
  it("patches only the name and note when only they changed, trimmed", async () => {
    const { call, calls } = fake({ "PATCH /api/clients/c1": item({ name: "New" }) });
    const out = await applyClientEdit(call, item(), edit({ name: " New ", note: " hi " }));
    expect(out.item.name).toBe("New");
    expect(calls).toEqual(['PATCH /api/clients/c1 {"name":"New","note":"hi"}']);
  });
  it("puts only the key when only a key was typed, trimmed", async () => {
    const { call, calls } = fake({ "PUT /api/clients/c1/anthropic-key": item({ keyLast4: "wxyz", payer: "client" }) });
    const out = await applyClientEdit(call, item(), edit({ keyInput: " sk-ant-wxyz " }));
    expect(out.item.keyLast4).toBe("wxyz");
    expect(calls).toEqual(['PUT /api/clients/c1/anthropic-key {"key":"sk-ant-wxyz"}']);
  });
  it("removes a saved key when asked, even with a key typed", async () => {
    const { call, calls } = fake({ "DELETE /api/clients/c1/anthropic-key": item() });
    const out = await applyClientEdit(call, item({ keyLast4: "abcd", payer: "client" }), edit({ removeKey: true, keyInput: "sk-ant-x" }));
    expect(out.item.keyLast4).toBeNull();
    expect(calls).toEqual(["DELETE /api/clients/c1/anthropic-key"]);
  });
  it("keeps the saved name when the key step fails after it, and reports the failure", async () => {
    const rejected = new ApiError("ANTHROPIC_KEY_INVALID");
    const { call, calls } = fake({ "PATCH /api/clients/c1": item({ name: "New" }), "PUT /api/clients/c1/anthropic-key": rejected });
    const out = await applyClientEdit(call, item(), edit({ name: "New", keyInput: "sk-ant-bad" }));
    expect(out.item.name).toBe("New");
    expect(out.failure).toBe(rejected);
    expect(calls.map((c) => c.split(" ").slice(0, 2).join(" "))).toEqual(["PATCH /api/clients/c1", "PUT /api/clients/c1/anthropic-key"]);
  });
});

describe("creating a client", () => {
  it("creates it, then puts the typed key", async () => {
    const { call, calls } = fake({ "POST /api/clients": { ...item(), id: "c9" }, "PUT /api/clients/c9/anthropic-key": item({ id: "c9", keyLast4: "wxyz", payer: "client" }) });
    const out = await createClientAction(call, edit({ name: " Acme ", note: " n ", keyInput: " sk-ant-wxyz " }));
    expect(out).toEqual({ id: "c9", failure: null, item: null });
    expect(calls).toEqual(['POST /api/clients {"name":"Acme","note":"n"}', 'PUT /api/clients/c9/anthropic-key {"key":"sk-ant-wxyz"}']);
  });
  it("sends no key step without a key, and no note when it is blank", async () => {
    const { call, calls } = fake({ "POST /api/clients": { ...item(), id: "c9" } });
    expect((await createClientAction(call, edit({ name: "Acme" }))).id).toBe("c9");
    expect(calls).toEqual(['POST /api/clients {"name":"Acme"}']);
  });
  it("hands back no client, never a throw, when the client cannot be read after its key is rejected", async () => {
    const rejected = new ApiError("ANTHROPIC_KEY_INVALID");
    const { call } = fake({ "POST /api/clients": { ...item(), id: "c9" }, "PUT /api/clients/c9/anthropic-key": rejected, "GET /api/clients/c9": new ApiError(undefined) });
    expect(await createClientAction(call, edit({ name: "Acme", keyInput: "sk-ant-bad" }))).toEqual({ id: "c9", failure: rejected, item: null });
  });
  it("keeps the created client when its key is rejected, and hands back the client as it stands to edit", async () => {
    const rejected = new ApiError("ANTHROPIC_KEY_INVALID");
    const stands = { ...item({ id: "c9", name: "Acme" }), keys: [], owner_key_last4: null };
    const { call } = fake({ "POST /api/clients": { ...item(), id: "c9" }, "PUT /api/clients/c9/anthropic-key": rejected, "GET /api/clients/c9": stands });
    const out = await createClientAction(call, edit({ name: "Acme", keyInput: "sk-ant-bad" }));
    expect(out.id).toBe("c9");
    expect(out.failure).toBe(rejected);
    expect(out.item).toEqual(item({ id: "c9", name: "Acme" }));
  });
});

describe("what the dialog becomes after a Save", () => {
  const rejected = new ApiError("ANTHROPIC_KEY_INVALID");
  it("closes on a saved edit, with the client to put in the list", async () => {
    const { call } = fake({ "PATCH /api/clients/c1": item({ name: "New" }) });
    expect(await submitClientDialog(call, { mode: "edit", client: item() }, edit({ name: "New" }))).toEqual({ kind: "saved", put: item({ name: "New" }) });
  });
  it("stays on the same client, putting nothing, when the first step fails", async () => {
    const down = new ApiError(undefined);
    const { call } = fake({ "PATCH /api/clients/c1": down });
    expect(await submitClientDialog(call, { mode: "edit", client: item() }, edit({ name: "New" }))).toEqual({ kind: "stay", dialog: { mode: "edit", client: item() }, put: null, failure: down });
  });
  it("stays on the client as it now stands when the key fails after the name saved", async () => {
    const { call } = fake({ "PATCH /api/clients/c1": item({ name: "New" }), "PUT /api/clients/c1/anthropic-key": rejected });
    expect(await submitClientDialog(call, { mode: "edit", client: item() }, edit({ name: "New", keyInput: "sk-ant-bad" }))).toEqual({ kind: "stay", dialog: { mode: "edit", client: item({ name: "New" }) }, put: item({ name: "New" }), failure: rejected });
  });
  it("goes to a created client's page", async () => {
    const { call } = fake({ "POST /api/clients": { ...item(), id: "c9" } });
    expect(await submitClientDialog(call, { mode: "create" }, edit({ name: "Acme" }))).toEqual({ kind: "created", id: "c9" });
  });
  it("turns a create whose key was rejected into an edit of the created client — never a second create", async () => {
    const stands = { ...item({ id: "c9", name: "Acme" }), keys: [], owner_key_last4: null };
    const { call } = fake({ "POST /api/clients": { ...item(), id: "c9" }, "PUT /api/clients/c9/anthropic-key": rejected, "GET /api/clients/c9": stands });
    expect(await submitClientDialog(call, { mode: "create" }, edit({ name: "Acme", keyInput: "sk-ant-bad" }))).toEqual({ kind: "stay", dialog: { mode: "edit", client: item({ id: "c9", name: "Acme" }) }, put: item({ id: "c9", name: "Acme" }), failure: rejected });
  });
  it("closes, for the list to reload, when the created client cannot be read back after its key failed", async () => {
    const { call } = fake({ "POST /api/clients": { ...item(), id: "c9" }, "PUT /api/clients/c9/anthropic-key": rejected, "GET /api/clients/c9": new ApiError(undefined) });
    expect(await submitClientDialog(call, { mode: "create" }, edit({ name: "Acme", keyInput: "sk-ant-bad" }))).toEqual({ kind: "createdKeyFailed", id: "c9", failure: rejected });
  });
  it("stays on New client when the create itself fails", async () => {
    const down = new ApiError(undefined);
    const { call } = fake({ "POST /api/clients": down });
    expect(await submitClientDialog(call, { mode: "create" }, edit({ name: "Acme" }))).toEqual({ kind: "stay", dialog: { mode: "create" }, put: null, failure: down });
  });
});
