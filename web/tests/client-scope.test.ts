import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { openDb } from "@/lib/db";
import { documents, userSettings } from "@/lib/db/schema";
import { encrypt } from "@/lib/crypto";
import { getConfig } from "@/lib/config";
import { handleExtract, type HandlerDeps } from "@/lib/extract-handler";
import type { EngineResult } from "@/lib/engine";
import type { Principal } from "@/lib/auth";
import { createApiKey } from "@/lib/api-keys";
import { createClient, deleteClient, setClientKey } from "@/lib/clients";
import { recordDocument } from "@/lib/documents";
import { ensureUser, updateUser } from "@/lib/users";
import { handleDeleteAllResults, handleDeleteDocument, handleGetDocument, handleListDocuments, handleUsage } from "@/lib/usage-handlers";
import { handleApiGetSettings, handleApiPatchSettings } from "@/lib/settings-handlers";

const masterKey = randomBytes(32);
const NOW = new Date("2026-09-06T12:00:00Z");
const okBody = { document_type: "teudat_zehut", fields: {}, validation: { overall: "unverified" }, warnings: [], regions: [], sefach: null,
  model: "anthropic/claude-opus-5", usage: [{ backend: "anthropic", model: "claude-opus-5", schema_name: "X", input_tokens: 100, output_tokens: 40, cache_read_tokens: 10, cache_write_tokens: 0 }] };

/** A clerk instance: "boss" is the admin, "mgr" a manager (policy as given) owning one client; the principal is the client's key or the manager's own. */
function setup(opts: { policy?: "server" | "own"; clientKey?: boolean; ownerKey?: boolean; engine?: EngineResult; as?: "client" | "owner"; authMode?: "clerk" | "none" } = {}) {
  const db = openDb(path.join(mkdtempSync(path.join(tmpdir(), "makor-cs-")), "t.sqlite3"));
  const authMode = opts.authMode ?? "clerk";
  ensureUser(db, "boss", NOW);
  ensureUser(db, "mgr", NOW);
  updateUser(db, "mgr", { role: "manager", keyPolicy: opts.policy ?? "server" });
  const client = createClient(db, "mgr", { name: "Acme", note: null }, NOW);
  if (opts.clientKey) setClientKey(db, "mgr", client.id, encrypt("sk-ant-client", masterKey), "ient", NOW);
  if (opts.ownerKey) db.insert(userSettings).values({ userId: "mgr", anthropicKeyEnc: encrypt("sk-ant-owner", masterKey), storeResults: true, updatedAt: "x" }).run();
  else db.insert(userSettings).values({ userId: "mgr", storeResults: true, updatedAt: "x" }).run();
  const ck = createApiKey(db, "mgr", "ck", NOW, client.id).key;
  const principals = {
    client: { userId: "mgr", apiKeyId: ck.id, clientId: client.id, via: "api" } as Principal,
    owner: { userId: "mgr", apiKeyId: null, clientId: null, via: "api" } as Principal,
  };
  const principal = principals[opts.as ?? "client"];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const calls: any[] = [];
  const deps: HandlerDeps = {
    db, masterKey, now: () => NOW, principal: async () => principal,
    config: getConfig({ AUTH_MODE: authMode, ENGINE_URL: "http://e", ENGINE_SECRET: "s", MAKOR_MASTER_KEY: masterKey.toString("base64"), DATA_DIR: "/x", TRIAL_DOCS: "5", NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_x", CLERK_SECRET_KEY: "sk_test_y" }),
    engine: async (file, filename, overrides) => { calls.push({ overrides }); return opts.engine ?? { status: 200, body: okBody, retryAfter: null }; },
  };
  return { db, deps, calls, client };
}

const png = () => new Blob([Buffer.from("89504e470d0a1a0a", "hex")], { type: "image/png" });
function extractRequest(fields: Record<string, string> = {}) {
  const form = new FormData();
  form.append("file", png(), "doc.png");
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  return new Request("http://x/api/v1/extract", { method: "POST", body: form });
}
const get = (url: string, method = "GET", body?: unknown) => new Request(`http://x${url}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json" } });
const rows = (db: ReturnType<typeof setup>["db"]) => db.select().from(documents).all();

describe("client key — which key pays on /api/v1/extract", () => {
  it("a client with its own key: the engine gets the client's decrypted key, the row is the client's, byok/client", async () => {
    const { db, deps, calls, client } = setup({ clientKey: true, ownerKey: true });
    const res = await handleExtract(extractRequest(), deps);
    expect(res.status).toBe(200);
    expect((await res.json()).meta).toMatchObject({ mode: "byok", trial_remaining: null });
    expect(calls[0].overrides.anthropicKey).toBe("sk-ant-client");
    expect(rows(db)[0]).toMatchObject({ userId: "mgr", clientId: client.id, mode: "byok", keySource: "client", status: 200 });
  });
  it("a client without a key under a server-key manager: no key sent, key_source server", async () => {
    const { db, deps, calls, client } = setup({ policy: "server", ownerKey: true });
    expect((await handleExtract(extractRequest(), deps)).status).toBe(200);
    expect(calls[0].overrides.anthropicKey).toBeUndefined();
    expect(rows(db)[0]).toMatchObject({ clientId: client.id, mode: "trial", keySource: "server" });
  });
  it("a client without a key under an own-key manager uses the manager's key", async () => {
    const { db, deps, calls } = setup({ policy: "own", ownerKey: true });
    expect((await handleExtract(extractRequest(), deps)).status).toBe(200);
    expect(calls[0].overrides.anthropicKey).toBe("sk-ant-owner");
    expect(rows(db)[0]).toMatchObject({ mode: "byok", keySource: "owner" });
  });
  it("a refusal row carries the client", async () => {
    const { db, deps, client } = setup({ policy: "own" });
    const res = await handleExtract(extractRequest(), deps);
    expect(res.status).toBe(402);
    expect(rows(db)[0]).toMatchObject({ clientId: client.id, errorCode: "ANTHROPIC_KEY_REQUIRED" });
    expect((await res.json()).detail).toBe("The account owner must add an Anthropic key before this client key can be used");
  });
  it("the owner's own refusal keeps the settings wording", async () => {
    const { deps } = setup({ policy: "own", as: "owner" });
    const res = await handleExtract(extractRequest(), deps);
    expect([res.status, (await res.json()).detail]).toEqual([402, "Your key policy is your own Anthropic key; add it in settings"]);
  });
  it("a pre-engine reject carries the client and its key source", async () => {
    const { db, deps, client } = setup({ clientKey: true });
    const form = new FormData();
    expect((await handleExtract(new Request("http://x/api/v1/extract", { method: "POST", body: form }), deps)).status).toBe(400);
    expect(rows(db)[0]).toMatchObject({ clientId: client.id, keySource: "client", errorCode: "NO_FILE" });
  });
  it("Anthropic's 401 on the client's key is 400 ANTHROPIC_KEY_INVALID naming the client", async () => {
    const { db, deps } = setup({ clientKey: true, engine: { status: 502, body: { detail: { message: "rejected", anthropic_status: 401 } }, retryAfter: null } });
    const res = await handleExtract(extractRequest(), deps);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("ANTHROPIC_KEY_INVALID");
    expect(body.detail).toContain("client");
    expect(rows(db)[0].errorCode).toBe("ANTHROPIC_KEY_INVALID");
  });
  it("the owner's own key rejected keeps the settings wording", async () => {
    const { deps } = setup({ policy: "own", ownerKey: true, as: "owner", engine: { status: 502, body: { detail: { message: "rejected", anthropic_status: 401 } }, retryAfter: null } });
    expect((await (await handleExtract(extractRequest(), deps)).json()).detail).toBe("Anthropic rejected the API key saved in settings");
  });
  it("an undecryptable client key is 500 KEY_DECRYPT_FAILED naming the client key, no engine call", async () => {
    const { db, deps, calls, client } = setup({ clientKey: true });
    db.$client.prepare("update clients set anthropic_key_enc = 'garbage' where id = ?").run(client.id);
    const res = await handleExtract(extractRequest(), deps);
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("KEY_DECRYPT_FAILED");
    expect(body.detail).toContain("client");
    expect(calls).toHaveLength(0);
  });
  it("a client deleted after authentication is 401 TOKEN_INVALID, no row, no engine call", async () => {
    const { db, deps, calls, client } = setup();
    deleteClient(db, "mgr", client.id, NOW);
    const res = await handleExtract(extractRequest(), deps);
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("TOKEN_INVALID");
    expect(calls).toHaveLength(0);
    expect(rows(db)).toHaveLength(0);
  });
  it("none mode: a client key with its own key still sends it (key_source local, as chooseKey decides)", async () => {
    const { db, deps, calls } = setup({ authMode: "none", clientKey: true, ownerKey: true });
    expect((await handleExtract(extractRequest(), deps)).status).toBe(200);
    expect(calls[0].overrides.anthropicKey).toBe("sk-ant-client");
    expect(rows(db)[0]).toMatchObject({ mode: "local", keySource: "local" });
  });
  it("the stored result follows the owner's store_results and is readable by that client", async () => {
    const { db, deps } = setup({ clientKey: true });
    const res = await handleExtract(extractRequest(), deps);
    const id = (await res.json()).meta.document_id;
    expect(rows(db)[0].resultEnc).not.toBeNull();
    const got = await handleGetDocument(get(`/api/v1/documents/${id}`), id, deps);
    expect(got.status).toBe(200);
    expect(JSON.parse(await got.text()).document_type).toBe("teudat_zehut");
  });
  it("a deleted client's in-flight extraction finishes without storing its result", async () => {
    const { db, deps, client } = setup({ clientKey: true });
    // The client is deleted while the engine is still working.
    deps.engine = async () => { deleteClient(db, "mgr", client.id, NOW); return { status: 200, body: okBody, retryAfter: null }; };
    const res = await handleExtract(extractRequest(), deps);
    expect(res.status).toBe(200);
    expect(rows(db)[0]).toMatchObject({ clientId: client.id, status: 200, resultEnc: null });
  });
});

describe("the model field", () => {
  it("a listed model overrides the settings for this request and lands on the row", async () => {
    const { db, deps, calls } = setup({ policy: "server" });
    const res = await handleExtract(extractRequest({ model: "claude-sonnet-5-5" }), deps);
    expect(res.status).toBe(200);
    expect(calls[0].overrides).toMatchObject({ backend: "anthropic", model: "claude-sonnet-5-5" });
    expect(rows(db)[0].model).toBe("claude-opus-5");   // what the engine reports it ran; the override is what it was asked
  });
  it("an unlisted model is 400 INVALID_MODEL listing the ids, before the engine", async () => {
    const { db, deps, calls } = setup();
    const res = await handleExtract(extractRequest({ model: "gpt" }), deps);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("INVALID_MODEL");
    expect(body.detail).toBe("choose one of: claude-opus-5-6, claude-fable-5-2, claude-opus-5-5, claude-sonnet-5-6, claude-opus-5, claude-sonnet-5-5, claude-sonnet-5, claude-haiku-4-5");
    expect(calls).toHaveLength(0);
    expect(rows(db)[0]).toMatchObject({ status: 400, errorCode: "INVALID_MODEL" });
  });
  it("an empty model is 400", async () => {
    const { deps } = setup();
    expect((await handleExtract(extractRequest({ model: "" }), deps)).status).toBe(400);
  });
  it("is 400 when the resolved backend is ollama", async () => {
    const { db, deps, calls } = setup({ authMode: "none", as: "owner" });
    db.update(userSettings).set({ backend: "ollama" }).run();
    const res = await handleExtract(extractRequest({ model: "claude-opus-5" }), deps);
    expect([res.status, (await res.json()).error]).toEqual([400, "INVALID_MODEL"]);
    expect(calls).toHaveLength(0);
  });
});

describe("client key — documents, usage, settings", () => {
  function seeded() {
    const s = setup({ clientKey: true });
    const base = { userId: "mgr", source: "api" as const, createdAt: NOW.toISOString(), status: 200, mode: "byok" };
    recordDocument(s.db, { ...base, id: "own1" });
    recordDocument(s.db, { ...base, id: "cl1", clientId: s.client.id, resultEnc: encrypt(JSON.stringify({ document_type: "x" }), masterKey) });
    recordDocument(s.db, { ...base, id: "cl2", clientId: s.client.id, status: 502 });
    return s;
  }
  it("lists only the client's documents and reads its stored result", async () => {
    const { deps } = seeded();
    const list = await (await handleListDocuments(get("/api/v1/documents"), deps)).json();
    expect(list.items.map((d: { id: string }) => d.id).sort()).toEqual(["cl1", "cl2"]);
    expect(await (await handleGetDocument(get("/api/v1/documents/cl1"), "cl1", deps)).json()).toEqual({ document_type: "x" });
    expect((await handleGetDocument(get("/api/v1/documents/own1"), "own1", deps)).status).toBe(404);
  });
  it("the owner's own key sees the client's row as 404", async () => {
    const { deps } = seeded();
    deps.principal = async () => ({ userId: "mgr", apiKeyId: null, clientId: null, via: "api" });
    expect((await handleGetDocument(get("/api/v1/documents/cl1"), "cl1", deps)).status).toBe(404);
    expect((await (await handleListDocuments(get("/api/v1/documents"), deps)).json()).items.map((d: { id: string }) => d.id)).toEqual(["own1"]);
  });
  it("DELETE a document and DELETE all results with a client key touch only that client's rows", async () => {
    const { db, deps, client } = seeded();
    expect((await handleDeleteDocument(get("/api/v1/documents/own1", "DELETE"), "own1", deps)).status).toBe(404);
    expect((await handleDeleteDocument(get("/api/v1/documents/cl1", "DELETE"), "cl1", deps)).status).toBe(204);
    expect(rows(db).find((d) => d.id === "cl1")!.resultEnc).toBeNull();
    recordDocument(db, { id: "own2", userId: "mgr", source: "api", createdAt: NOW.toISOString(), status: 200, mode: "byok", resultEnc: "x" });
    recordDocument(db, { id: "cl3", userId: "mgr", clientId: client.id, source: "api", createdAt: NOW.toISOString(), status: 200, mode: "byok", resultEnc: "x" });
    expect(await (await handleDeleteAllResults(get("/api/v1/documents", "DELETE"), deps)).json()).toEqual({ deleted: 1 });
    expect(rows(db).find((d) => d.id === "own2")!.resultEnc).toBe("x");
  });
  it("the owner's own key cannot delete a client's result, and deleting all leaves it", async () => {
    const { db, deps } = seeded();
    deps.principal = async () => ({ userId: "mgr", apiKeyId: null, clientId: null, via: "api" });
    expect((await handleDeleteDocument(get("/api/v1/documents/cl1", "DELETE"), "cl1", deps)).status).toBe(404);
    expect(rows(db).find((d) => d.id === "cl1")!.resultEnc).not.toBeNull();
    expect((await (await handleDeleteAllResults(get("/api/v1/documents", "DELETE"), deps)).json()).deleted).toBe(0);
    expect(rows(db).find((d) => d.id === "cl1")!.resultEnc).not.toBeNull();
  });
  it("usage counts the client's scope, trial_* are null, the client's key is byok", async () => {
    const { deps } = seeded();
    expect(await (await handleUsage(get("/api/v1/usage"), deps)).json()).toMatchObject({ mode: "byok", byok: true, unlimited: false, trial_docs: null, trial_used: null, trial_remaining: null, docs_this_month: 2, ok_this_month: 1, failed_this_month: 1, total: 2 });
  });
  it("usage for a client on the server's key is unlimited, not byok", async () => {
    const { deps } = setup({ policy: "server" });
    expect(await (await handleUsage(get("/api/v1/usage"), deps)).json()).toMatchObject({ mode: "trial", unlimited: true, byok: false, trial_remaining: null, trial_used: null, trial_docs: null });
  });
  it("settings are 403 CLIENT_KEY_FORBIDDEN on GET and PATCH, before the body is read", async () => {
    const { deps, db } = seeded();
    const res = await handleApiGetSettings(get("/api/v1/settings"), deps);
    expect([res.status, (await res.json()).error]).toEqual([403, "CLIENT_KEY_FORBIDDEN"]);
    const patch = await handleApiPatchSettings(get("/api/v1/settings", "PATCH", { store_results: true }), deps);
    expect([patch.status, (await patch.json()).error]).toEqual([403, "CLIENT_KEY_FORBIDDEN"]);
    expect((await handleApiPatchSettings(new Request("http://x/api/v1/settings", { method: "PATCH", body: "not json" }), deps)).status).toBe(403);
    expect(db.select().from(userSettings).all()[0].storeResults).toBe(true);
  });
});
