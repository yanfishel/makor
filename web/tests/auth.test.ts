import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { openDb } from "@/lib/db";
import { eq } from "drizzle-orm";
import { apiKeys, clients, users } from "@/lib/db/schema";
import { hashApiKey } from "@/lib/api-keys";
import { AuthError, getPrincipal } from "@/lib/auth";
import { getConfig } from "@/lib/config";
import { handleCreateKey } from "@/lib/keys-handlers";
import { recordInvitation } from "@/lib/invitations";
import { ensureUser, getUser, updateUser } from "@/lib/users";
import { createApiKey, revokeApiKey } from "@/lib/api-keys";
import { createClient, deleteClient } from "@/lib/clients";

const TOKEN = "ak_" + "a".repeat(43);

/** A plain (non-admin) users row for the key's owner, so it never shifts who "the first user" is. */
function dbWithKey(revoked = false, withUser = true) {
  const db = openDb(path.join(mkdtempSync(path.join(tmpdir(), "makor-auth-")), "t.sqlite3"));
  if (withUser) db.insert(users).values({ userId: "user_1", role: "user", trialUnlimited: false, email: null, createdAt: "2026-09-06T00:00:00Z", lastSeenAt: "2026-09-06T00:00:00Z" }).run();
  db.insert(apiKeys).values({ id: "k1", userId: "user_1", name: "test", prefix: TOKEN.slice(0, 8), hash: hashApiKey(TOKEN),
    createdAt: "2026-09-06T00:00:00Z", revokedAt: revoked ? "2026-09-06T01:00:00Z" : null }).run();
  return db;
}

const req = (headers: Record<string, string> = {}) => new Request("http://x/api/v1/extract", { method: "GET", headers });

describe("getPrincipal", () => {
  it("none mode without a header is the local user", async () => {
    await expect(getPrincipal(req(), { db: dbWithKey(), authMode: "none" })).resolves.toEqual({ userId: "local", apiKeyId: null, clientId: null, via: "session" });
  });
  it("a valid ak_ key wins over the mode", async () => {
    await expect(getPrincipal(req({ authorization: `Bearer ${TOKEN}` }), { db: dbWithKey(), authMode: "none" }))
      .resolves.toEqual({ userId: "user_1", apiKeyId: "k1", clientId: null, via: "api" });
  });
  it("an unknown or revoked key is TOKEN_INVALID", async () => {
    await expect(getPrincipal(req({ authorization: "Bearer ak_" + "b".repeat(43) }), { db: dbWithKey(), authMode: "none" })).rejects.toMatchObject({ code: "TOKEN_INVALID" });
    await expect(getPrincipal(req({ authorization: `Bearer ${TOKEN}` }), { db: dbWithKey(true), authMode: "none" })).rejects.toMatchObject({ code: "TOKEN_INVALID" });
  });
  it("a malformed bearer is TOKEN_INVALID, not a fallthrough to local", async () => {
    await expect(getPrincipal(req({ authorization: "Bearer nope" }), { db: dbWithKey(), authMode: "none" })).rejects.toBeInstanceOf(AuthError);
  });
  it("a valid key whose user row is gone is TOKEN_INVALID; with the row it resolves", async () => {
    await expect(getPrincipal(req({ authorization: `Bearer ${TOKEN}` }), { db: dbWithKey(false, false), authMode: "none" })).rejects.toMatchObject({ code: "TOKEN_INVALID" });
    await expect(getPrincipal(req({ authorization: `Bearer ${TOKEN}` }), { db: dbWithKey(false, true), authMode: "none" })).resolves.toEqual({ userId: "user_1", apiKeyId: "k1", clientId: null, via: "api" });
  });
  it("clerk mode resolves the session user through the injected lookup", async () => {
    await expect(getPrincipal(req(), { db: dbWithKey(), authMode: "clerk", adminEmail: "a@example.com", sessionUserId: async () => "user_2abc", userEmails: async () => [{ email: "a@example.com", verified: true }] }))
      .resolves.toEqual({ userId: "user_2abc", apiKeyId: null, clientId: null, via: "session" });
    await expect(getPrincipal(req(), { db: dbWithKey(), authMode: "clerk", sessionUserId: async () => null })).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  });
  it("an ak_ key still wins over a session in clerk mode", async () => {
    await expect(getPrincipal(req({ authorization: `Bearer ${TOKEN}` }), { db: dbWithKey(), authMode: "clerk", sessionUserId: async () => "user_2abc" }))
      .resolves.toMatchObject({ userId: "user_1", via: "api" });
  });
});

describe("getPrincipal registers session users", () => {
  it("none mode: the local user is registered and, being first, is the admin", async () => {
    const db = dbWithKey();
    await getPrincipal(req(), { db, authMode: "none" });
    expect(getUser(db, "local")).toMatchObject({ role: "admin" });
  });
  it("clerk mode: an invited address is admitted, a stranger is INVITE_REQUIRED (403) and nothing is written", async () => {
    const db = dbWithKey();
    recordInvitation(db, { clerkInvitationId: "inv_1", email: "invitee@example.com", invitedBy: "system" }, new Date());
    const as = (userId: string, email: string, verified = true) => ({ db, authMode: "clerk" as const, adminEmail: null, sessionUserId: async () => userId, userEmails: async () => [{ email, verified }] });
    await expect(getPrincipal(req(), as("user_2abc", "invitee@example.com"))).resolves.toMatchObject({ userId: "user_2abc" });
    expect(getUser(db, "user_2abc")).toMatchObject({ role: "user", email: "invitee@example.com" });
    const refused = getPrincipal(req(), as("user_3def", "stranger@example.com"));
    await expect(refused).rejects.toMatchObject({ code: "INVITE_REQUIRED", status: 403 });
    expect(getUser(db, "user_3def")).toBeUndefined();
  });
  it("clerk mode: MAKOR_ADMIN_EMAIL is admitted as admin", async () => {
    const db = dbWithKey();
    await getPrincipal(req(), { db, authMode: "clerk", adminEmail: "admin@example.com", sessionUserId: async () => "user_admin", userEmails: async () => [{ email: "admin@example.com", verified: true }] });
    expect(getUser(db, "user_admin")).toMatchObject({ role: "admin" });
  });
  it("clerk mode: an existing row keeps access; a missing e-mail is looked up once, a failed lookup is not fatal", async () => {
    const db = dbWithKey();
    ensureUser(db, "user_old", new Date());
    let lookups = 0;
    const deps = (userEmails: () => Promise<{ email: string; verified: boolean }[]>) => ({ db, authMode: "clerk" as const, adminEmail: null, sessionUserId: async () => "user_old", userEmails });
    await expect(getPrincipal(req(), deps(async () => { throw new Error("clerk down"); }))).resolves.toMatchObject({ userId: "user_old" });
    await getPrincipal(req(), deps(async () => { lookups++; return [{ email: "Old@Example.com", verified: true }]; }));
    await getPrincipal(req(), deps(async () => { lookups++; return []; }));
    expect(lookups).toBe(1);
    expect(getUser(db, "user_old")?.email).toBe("old@example.com");
  });
  it("an ak_ key never registers or promotes anyone", async () => {
    const db = dbWithKey();
    const before = getUser(db, "user_1");
    await getPrincipal(req({ authorization: `Bearer ${TOKEN}` }), { db, authMode: "clerk" });
    expect(getUser(db, "user_1")).toEqual(before);
  });
});

describe("getPrincipal with a client key", () => {
  const NOW = new Date("2026-12-10T00:00:00Z");
  function setup(role: "manager" | "user" = "manager") {
    const db = openDb(path.join(mkdtempSync(path.join(tmpdir(), "makor-auth-c-")), "t.sqlite3"));
    ensureUser(db, "adm", NOW);
    ensureUser(db, "mgr", NOW);
    if (role === "manager") updateUser(db, "mgr", { role: "manager" });
    const client = createClient(db, "mgr", { name: "Acme", note: null }, NOW);
    const { token, key } = createApiKey(db, "mgr", "k", NOW, client.id);
    const call = () => getPrincipal(req({ authorization: `Bearer ${token}` }), { db, authMode: "clerk" });
    return { db, client, key, call };
  }
  it("resolves to the owner with the client id", async () => {
    const { client, key, call } = setup();
    await expect(call()).resolves.toEqual({ userId: "mgr", apiKeyId: key.id, clientId: client.id, via: "api" });
  });
  it("dies with a deleted client", async () => {
    const { db, client, call } = setup();
    deleteClient(db, "mgr", client.id, NOW);
    await expect(call()).rejects.toMatchObject({ code: "TOKEN_INVALID", message: "Unknown or revoked API key" });
  });
  it("is suspended while the owner is a plain user and back on re-promotion", async () => {
    const { db, call } = setup();
    updateUser(db, "mgr", { role: "user" });
    await expect(call()).rejects.toMatchObject({ code: "TOKEN_INVALID" });
    updateUser(db, "mgr", { role: "manager" });
    await expect(call()).resolves.toMatchObject({ userId: "mgr" });
  });
  it("a revoked client key stays dead after re-promotion", async () => {
    const { db, client, key, call } = setup();
    revokeApiKey(db, "mgr", key.id, NOW, client.id);
    updateUser(db, "mgr", { role: "user" });
    updateUser(db, "mgr", { role: "manager" });
    await expect(call()).rejects.toMatchObject({ code: "TOKEN_INVALID" });
  });
  it("a client whose owner row is missing does not resolve", async () => {
    const { db, call } = setup();
    db.$client.prepare("delete from users where user_id = 'mgr'").run();
    await expect(call()).rejects.toMatchObject({ code: "TOKEN_INVALID" });
  });
});

describe("getPrincipal — client key integrity", () => {
  const NOW = new Date("2026-12-10T00:00:00Z");
  function clientKeyDb() {
    const db = openDb(path.join(mkdtempSync(path.join(tmpdir(), "makor-auth-i-")), "t.sqlite3"));
    ensureUser(db, "adm", NOW);
    ensureUser(db, "mgr", NOW);
    updateUser(db, "mgr", { role: "manager" });
    const client = createClient(db, "mgr", { name: "Acme", note: null }, NOW);
    const { token } = createApiKey(db, "mgr", "k", NOW, client.id);
    return { db, client, call: () => getPrincipal(req({ authorization: `Bearer ${token}` }), { db, authMode: "clerk" }) };
  }
  it("a deleted client kills its key even when the key was not revoked", async () => {
    const { db, client, call } = clientKeyDb();
    db.update(clients).set({ deletedAt: NOW.toISOString() }).where(eq(clients.id, client.id)).run();
    await expect(call()).rejects.toMatchObject({ code: "TOKEN_INVALID" });
  });
  it("a key whose owner is not the client's owner does not resolve", async () => {
    const { db, client, call } = clientKeyDb();
    ensureUser(db, "other", NOW);
    updateUser(db, "other", { role: "manager" });
    db.update(clients).set({ ownerId: "other" }).where(eq(clients.id, client.id)).run();
    await expect(call()).rejects.toMatchObject({ code: "TOKEN_INVALID" });
  });
});

describe("getPrincipal — cross-site requests", () => {
  const SITE = "https://makor.example";
  const send = (method: string, headers: Record<string, string> = {}) => new Request("http://web:3000/api/keys", { method, headers });
  const session = (db = dbWithKey()) => ({ db, authMode: "clerk" as const, siteUrl: SITE, adminEmail: "a@example.com", sessionUserId: async () => "user_2abc", userEmails: async () => [{ email: "a@example.com", verified: true }] });
  const refused = { code: "ORIGIN_FORBIDDEN", status: 403 };

  it.each(["POST", "PUT", "PATCH", "DELETE"])("clerk mode: %s passes from the site and is refused from anywhere else", async (method) => {
    await expect(getPrincipal(send(method, { origin: SITE }), session())).resolves.toMatchObject({ userId: "user_2abc", via: "session" });
    for (const origin of ["https://evil.example", "https://test.makor.example", "http://makor.example", "https://makor.example:8443", "https://makor.example.evil.example", "null", ""]) {
      await expect(getPrincipal(send(method, { origin }), session()), origin).rejects.toMatchObject(refused);
    }
  });
  it("clerk mode: a missing Origin is refused, and a Host that matches a foreign one does not help", async () => {
    await expect(getPrincipal(send("DELETE"), session())).rejects.toMatchObject(refused);
    await expect(getPrincipal(send("DELETE", { origin: "https://evil.example", host: "evil.example" }), session())).rejects.toMatchObject(refused);
  });
  it("clerk mode: reads are not checked", async () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) await expect(getPrincipal(send(method, { origin: "https://evil.example" }), session())).resolves.toMatchObject({ via: "session" });
  });
  it("clerk mode: a refused request registers nobody, and a signed-out one is still UNAUTHENTICATED", async () => {
    const db = dbWithKey();
    await expect(getPrincipal(send("POST", { origin: "https://evil.example" }), session(db))).rejects.toMatchObject(refused);
    expect(getUser(db, "user_2abc")).toBeUndefined();
    await expect(getPrincipal(send("POST"), { ...session(), sessionUserId: async () => null })).rejects.toMatchObject({ code: "UNAUTHENTICATED", status: 401 });
  });
  it("an API key is never checked: no Origin, or any", async () => {
    for (const headers of [{}, { origin: "https://evil.example" }] as Record<string, string>[]) {
      for (const authMode of ["clerk", "none"] as const) {
        await expect(getPrincipal(send("POST", { ...headers, authorization: `Bearer ${TOKEN}` }), { ...session(), authMode })).resolves.toMatchObject({ userId: "user_1", via: "api" });
      }
    }
  });
  it("none mode: keyless curl and the instance's own pages under any name pass, another site does not", async () => {
    const local = () => ({ db: dbWithKey(), authMode: "none" as const, siteUrl: "http://localhost:3000" });
    for (const headers of [{}, { origin: "http://localhost:3000", host: "web:3000" }, { origin: "http://127.0.0.1:3000", host: "127.0.0.1:3000" }, { origin: "http://192.168.1.5:3000", host: "192.168.1.5:3000" }] as Record<string, string>[]) {
      await expect(getPrincipal(send("POST", headers), local())).resolves.toMatchObject({ userId: "local" });
    }
    for (const origin of ["https://evil.example", "http://localhost:4000", "null"]) {
      await expect(getPrincipal(send("POST", { origin, host: "localhost:3000" }), local()), origin).rejects.toMatchObject(refused);
    }
  });
  it("answers 403 through a handler, and nothing is written", async () => {
    const db = dbWithKey();
    const deps = { db, masterKey: randomBytes(32), config: getConfig({ AUTH_MODE: "none", DATA_DIR: "/x" }), principal: (r: Request) => getPrincipal(r, session(db)) };
    const res = await handleCreateKey(send("POST", { origin: "https://evil.example" }), deps);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "ORIGIN_FORBIDDEN" });
    expect(db.select().from(apiKeys).all()).toHaveLength(1);
  });
});

describe("every API route resolves its caller through getPrincipal", () => {
  const root = path.join(import.meta.dirname, "..", "app", "api");
  const routes = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => path.basename(f) === "route.ts");
  it("finds the routes", () => expect(routes.length).toBeGreaterThan(30));
  it.each(routes)("%s passes the shared deps to its handler", (file) => {
    const source = readFileSync(path.join(root, file), "utf8");
    const handlers = source.match(/export (const|async function|function) (GET|POST|PUT|PATCH|DELETE)\b/g) ?? [];
    expect(handlers.length).toBeGreaterThan(0);
    expect(source.match(/\b(readDeps|registriesDeps|ratesDeps|ratesAdminDeps)\(\)/g) ?? []).toHaveLength(handlers.length);
  });
});
