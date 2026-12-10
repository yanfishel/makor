import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { openDb } from "@/lib/db";
import { getConfig } from "@/lib/config";
import { decrypt } from "@/lib/crypto";
import type { Principal } from "@/lib/auth";
import { createApiKey } from "@/lib/api-keys";
import { createClient, getClient, setClientKey } from "@/lib/clients";
import { userSettings } from "@/lib/db/schema";
import { ensureUser, updateUser } from "@/lib/users";
import { MAX_ACTIVE_KEYS } from "@/lib/keys-handlers";
import {
  handleClientAnthropicKeyDelete, handleClientAnthropicKeyPut, handleClientKeyCreate, handleClientKeyRevoke,
  handleCreateClient, handleDeleteClient, handleGetClient, handleListClients, handlePatchClient, type ClientsDeps,
} from "@/lib/clients-handlers";

const masterKey = randomBytes(32);
const NOW = new Date("2026-12-10T12:00:00Z");
const session = (userId: string): Principal => ({ userId, apiKeyId: null, clientId: null, via: "session" });

function setup(as = "mgr", fetchStatus = 200) {
  const db = openDb(path.join(mkdtempSync(path.join(tmpdir(), "makor-ch-")), "t.sqlite3"));
  for (const id of ["boss", "mgr", "mgr2", "usr"]) ensureUser(db, id, NOW);
  updateUser(db, "mgr", { role: "manager", keyPolicy: "server" });
  updateUser(db, "mgr2", { role: "manager", keyPolicy: "own" });
  const state = { principal: session(as) };
  const deps: ClientsDeps = {
    db, masterKey, now: () => NOW, principal: async () => state.principal,
    config: getConfig({ AUTH_MODE: "clerk", ENGINE_URL: "http://e", ENGINE_SECRET: "s", MAKOR_MASTER_KEY: masterKey.toString("base64"), DATA_DIR: "/x", NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_x", CLERK_SECRET_KEY: "sk_test_y" }),
    fetchImpl: (async () => new Response("{}", { status: fetchStatus })) as unknown as typeof fetch,
  };
  return { db, deps, state };
}
const req = (method: string, body?: unknown) => new Request("http://x/api/clients", { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json" } });
const errOf = async (res: Response) => (await res.json()).error;

describe("access", () => {
  it("a user is 403 OWNER_REQUIRED", async () => {
    const { deps } = setup("usr");
    const res = await handleListClients(req("GET"), deps);
    expect([res.status, await errOf(res)]).toEqual([403, "OWNER_REQUIRED"]);
    expect((await handleCreateClient(req("POST", { name: "A" }), deps)).status).toBe(403);
  });
  it("an API-key principal is 403 SESSION_REQUIRED", async () => {
    const { deps, state } = setup();
    state.principal = { userId: "mgr", apiKeyId: "k", clientId: null, via: "api" };
    const res = await handleListClients(req("GET"), deps);
    expect([res.status, await errOf(res)]).toEqual([403, "SESSION_REQUIRED"]);
  });
  it("the admin and a manager are let in", async () => {
    expect((await handleListClients(req("GET"), setup("boss").deps)).status).toBe(200);
    expect((await handleListClients(req("GET"), setup("mgr").deps)).status).toBe(200);
  });
});

describe("create, list, read, patch, delete", () => {
  it("creates with a trimmed name, validates name and note", async () => {
    const { deps } = setup();
    const res = await handleCreateClient(req("POST", { name: "  Acme ", note: "n" }), deps);
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ name: "Acme", note: "n", keyLast4: null, deletedAt: null });
    for (const name of ["", "   ", "x".repeat(65), 5]) {
      const bad = await handleCreateClient(req("POST", { name }), deps);
      expect([bad.status, await errOf(bad)]).toEqual([400, "INVALID_NAME"]);
    }
    const bad = await handleCreateClient(req("POST", { name: "A", note: "x".repeat(501) }), deps);
    expect([bad.status, await errOf(bad)]).toEqual([400, "INVALID_NOTE"]);
  });
  it("lists the owner's live clients with payer and activeKeys, and owner_key_last4", async () => {
    const { db, deps } = setup();
    const a = createClient(db, "mgr", { name: "A", note: null }, NOW);
    const gone = createClient(db, "mgr", { name: "Gone", note: null }, NOW);
    createClient(db, "mgr2", { name: "Other", note: null }, NOW);
    createApiKey(db, "mgr", "k1", NOW, a.id);
    const revoked = createApiKey(db, "mgr", "k2", NOW, a.id);
    await handleClientKeyRevoke(req("DELETE"), a.id, revoked.key.id, deps);
    await handleDeleteClient(req("DELETE"), gone.id, deps);
    db.insert(userSettings).values({ userId: "mgr", anthropicKeyEnc: "x", anthropicKeyLast4: "abcd", storeResults: true, updatedAt: "x" }).run();
    const body = await (await handleListClients(req("GET"), deps)).json();
    expect(body.owner_key_last4).toBe("abcd");
    expect(body.clients).toHaveLength(1);
    expect(body.clients[0]).toMatchObject({ id: a.id, payer: "server", activeKeys: 1 });
  });
  it("owner_key_last4 is null without a key", async () => {
    expect((await (await handleListClients(req("GET"), setup().deps)).json()).owner_key_last4).toBeNull();
  });
  it("payer: owner policy with and without the owner's key, and the client's own key", async () => {
    const { db, deps, state } = setup("mgr2");
    const c = createClient(db, "mgr2", { name: "C", note: null }, NOW);
    expect((await (await handleListClients(req("GET"), deps)).json()).clients[0].payer).toBe("none");
    db.insert(userSettings).values({ userId: "mgr2", anthropicKeyEnc: "x", anthropicKeyLast4: "wxyz", storeResults: true, updatedAt: "x" }).run();
    expect((await (await handleListClients(req("GET"), deps)).json()).clients[0].payer).toBe("owner");
    setClientKey(db, "mgr2", c.id, "enc", "1234", NOW);
    expect((await (await handleListClients(req("GET"), deps)).json()).clients[0].payer).toBe("client");
    void state;
  });
  it("GET one includes keys; another owner's or a deleted id is 404", async () => {
    const { db, deps } = setup();
    const a = createClient(db, "mgr", { name: "A", note: null }, NOW);
    const other = createClient(db, "mgr2", { name: "B", note: null }, NOW);
    createApiKey(db, "mgr", "k1", NOW, a.id);
    const body = await (await handleGetClient(req("GET"), a.id, deps)).json();
    expect(body).toMatchObject({ id: a.id, payer: "server", activeKeys: 1 });
    expect(body.keys).toHaveLength(1);
    expect((await handleGetClient(req("GET"), other.id, deps)).status).toBe(404);
    await handleDeleteClient(req("DELETE"), a.id, deps);
    expect((await handleGetClient(req("GET"), a.id, deps)).status).toBe(404);
  });
  it("manager A cannot patch or delete manager B's client", async () => {
    const { db, deps } = setup();
    const other = createClient(db, "mgr2", { name: "B", note: null }, NOW);
    expect((await handlePatchClient(req("PATCH", { name: "Z" }), other.id, deps)).status).toBe(404);
    expect((await handleDeleteClient(req("DELETE"), other.id, deps)).status).toBe(404);
    expect((await handleClientAnthropicKeyPut(req("PUT", { key: "sk-ant-abcdef" }), other.id, deps)).status).toBe(404);
    expect((await handleClientKeyCreate(req("POST", { name: "k" }), other.id, deps)).status).toBe(404);
    expect(getClient(db, "mgr2", other.id)!.name).toBe("B");
  });
  it("patches name and note with validation; delete is 204 then 404", async () => {
    const { db, deps } = setup();
    const a = createClient(db, "mgr", { name: "A", note: "old" }, NOW);
    const ok = await handlePatchClient(req("PATCH", { name: " New ", note: null }), a.id, deps);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ name: "New", note: null, payer: "server" });
    expect((await handlePatchClient(req("PATCH", { name: "" }), a.id, deps)).status).toBe(400);
    expect((await handlePatchClient(req("PATCH", { note: "x".repeat(501) }), a.id, deps)).status).toBe(400);
    expect((await handleDeleteClient(req("DELETE"), a.id, deps)).status).toBe(204);
    expect((await handleDeleteClient(req("DELETE"), a.id, deps)).status).toBe(404);
  });
});

describe("review fixes", () => {
  it("trims the note on create and patch; a whitespace-only note is stored as none", async () => {
    const { deps } = setup();
    const made = await (await handleCreateClient(req("POST", { name: "A", note: "  hello  " }), deps)).json();
    expect(made.note).toBe("hello");
    const blank = await (await handleCreateClient(req("POST", { name: "B", note: "   " }), deps)).json();
    expect(blank.note).toBeNull();
    const patched = await handlePatchClient(req("PATCH", { note: " abc " }), made.id, deps);
    expect((await patched.json()).note).toBe("abc");
    const cleared = await handlePatchClient(req("PATCH", { note: "   " }), made.id, deps);
    expect((await cleared.json()).note).toBeNull();
  });
  it("PATCH with an empty or unparsable body is 400 INVALID_BODY and leaves updated_at alone", async () => {
    const { db, deps } = setup();
    const a = createClient(db, "mgr", { name: "A", note: null }, NOW);
    for (const body of [{}, { other: 1 }]) {
      const res = await handlePatchClient(req("PATCH", body), a.id, deps);
      expect([res.status, await errOf(res)]).toEqual([400, "INVALID_BODY"]);
    }
    const raw = await handlePatchClient(new Request("http://x/api/clients/1", { method: "PATCH", body: "not json" }), a.id, deps);
    expect(raw.status).toBe(400);
    expect(getClient(db, "mgr", a.id)!.updatedAt).toBe(a.updatedAt);
  });
  it("GET one carries owner_key_last4", async () => {
    const { db, deps } = setup();
    const a = createClient(db, "mgr", { name: "A", note: null }, NOW);
    expect((await (await handleGetClient(req("GET"), a.id, deps)).json()).owner_key_last4).toBeNull();
    db.insert(userSettings).values({ userId: "mgr", anthropicKeyEnc: "x", anthropicKeyLast4: "abcd", storeResults: true, updatedAt: "x" }).run();
    expect((await (await handleGetClient(req("GET"), a.id, deps)).json()).owner_key_last4).toBe("abcd");
  });
  it("PUT anthropic-key on a deleted client is 404 and stores nothing", async () => {
    const { db, deps } = setup();
    const a = createClient(db, "mgr", { name: "A", note: null }, NOW);
    await handleDeleteClient(req("DELETE"), a.id, deps);
    expect((await handleClientAnthropicKeyPut(req("PUT", { key: "sk-ant-abcdef" }), a.id, deps)).status).toBe(404);
  });
  it("a revoked key leaves activeKeys but stays in the client's key list", async () => {
    const { db, deps } = setup();
    const a = createClient(db, "mgr", { name: "A", note: null }, NOW);
    createApiKey(db, "mgr", "k1", NOW, a.id);
    const k2 = createApiKey(db, "mgr", "k2", NOW, a.id);
    await handleClientKeyRevoke(req("DELETE"), a.id, k2.key.id, deps);
    const body = await (await handleGetClient(req("GET"), a.id, deps)).json();
    expect(body.activeKeys).toBe(1);
    expect(body.keys).toHaveLength(2);
  });
});

describe("the client's Anthropic key", () => {
  it("stores a verified key encrypted, then deletes it", async () => {
    const { db, deps } = setup();
    const a = createClient(db, "mgr", { name: "A", note: null }, NOW);
    const res = await handleClientAnthropicKeyPut(req("PUT", { key: "sk-ant-api03-abcdef" }), a.id, deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ keyLast4: "cdef", payer: "client" });
    expect(decrypt(getClient(db, "mgr", a.id)!.anthropicKeyEnc!, masterKey)).toBe("sk-ant-api03-abcdef");
    const del = await handleClientAnthropicKeyDelete(req("DELETE"), a.id, deps);
    expect(del.status).toBe(200);
    expect(await del.json()).toMatchObject({ keyLast4: null, payer: "server" });
    expect(getClient(db, "mgr", a.id)!.anthropicKeyEnc).toBeNull();
  });
  it("rejects an empty, invalid or unreachable key", async () => {
    const { db, deps } = setup();
    const a = createClient(db, "mgr", { name: "A", note: null }, NOW);
    expect((await handleClientAnthropicKeyPut(req("PUT", { key: "" }), a.id, deps)).status).toBe(400);
    const inv = setup("mgr", 401);
    const b = createClient(inv.db, "mgr", { name: "B", note: null }, NOW);
    const r = await handleClientAnthropicKeyPut(req("PUT", { key: "sk-ant-bad" }), b.id, inv.deps);
    expect([r.status, await errOf(r)]).toEqual([400, "ANTHROPIC_KEY_INVALID"]);
    const un = setup("mgr", 503);
    const c = createClient(un.db, "mgr", { name: "C", note: null }, NOW);
    const u = await handleClientAnthropicKeyPut(req("PUT", { key: "sk-ant-bad" }), c.id, un.deps);
    expect([u.status, await errOf(u)]).toEqual([502, "ANTHROPIC_UNREACHABLE"]);
    void db;
  });
});

describe("the client's API keys", () => {
  it("creates a key (token shown once), refuses past the limit, revokes within the client only", async () => {
    const { db, deps } = setup();
    const a = createClient(db, "mgr", { name: "A", note: null }, NOW);
    const b = createClient(db, "mgr", { name: "B", note: null }, NOW);
    const res = await handleClientKeyCreate(req("POST", { name: "ci" }), a.id, deps);
    expect(res.status).toBe(201);
    const { token, key } = await res.json();
    expect(token).toMatch(/^ak_/);
    expect(key.name).toBe("ci");
    const bad = await handleClientKeyCreate(req("POST", { name: "" }), a.id, deps);
    expect([bad.status, await errOf(bad)]).toEqual([400, "INVALID_NAME"]);
    expect((await handleClientKeyRevoke(req("DELETE"), b.id, key.id, deps)).status).toBe(404);
    expect((await handleClientKeyRevoke(req("DELETE"), a.id, key.id, deps)).status).toBe(204);
    expect((await handleClientKeyRevoke(req("DELETE"), a.id, key.id, deps)).status).toBe(404);
    for (let i = 0; i < MAX_ACTIVE_KEYS; i++) createApiKey(db, "mgr", `k${i}`, NOW, a.id);
    const full = await handleClientKeyCreate(req("POST", { name: "over" }), a.id, deps);
    expect([full.status, await errOf(full)]).toEqual([409, "KEY_LIMIT"]);
    expect((await handleClientKeyCreate(req("POST", { name: "ok" }), b.id, deps)).status).toBe(201);
  });
});
