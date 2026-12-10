import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { openDb, type Db } from "@/lib/db";
import { getConfig } from "@/lib/config";
import type { Principal } from "@/lib/auth";
import { clients, documents } from "@/lib/db/schema";
import { ensureUser, updateUser } from "@/lib/users";
import type { ReadDeps } from "@/lib/usage-handlers";
import {
  handleAdminOverview, handleAdminOwnerDocuments, handleAdminOwnerReport, handleOwnerDocuments, handleOwnerReport,
} from "@/lib/reports-handlers";

const masterKey = randomBytes(32);
const NOW = new Date("2026-12-10T12:00:00Z");
const session = (userId: string): Principal => ({ userId, apiKeyId: null, clientId: null, via: "session" });

let n = 0;
function doc(db: Db, o: Partial<typeof documents.$inferInsert> & { userId: string }) {
  db.insert(documents).values({ id: `d${++n}`, createdAt: "2026-12-05T10:00:00.000Z", status: 200, mode: "byok", source: "api", tokensIn: 0, tokensOut: 0, tokensCached: 0, latencyMs: 1, costUsd: null, ...o }).run();
}
function client(db: Db, id: string, ownerId: string, name: string) {
  db.insert(clients).values({ id, ownerId, name, note: null, anthropicKeyEnc: null, anthropicKeyLast4: null, createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", deletedAt: null }).run();
}

function setup(as = "mgr") {
  const db = openDb(path.join(mkdtempSync(path.join(tmpdir(), "makor-rh-")), "t.sqlite3"));
  for (const id of ["boss", "mgr", "mgr2", "usr"]) ensureUser(db, id, NOW);
  updateUser(db, "mgr", { role: "manager", keyPolicy: "server" });
  updateUser(db, "mgr2", { role: "manager", keyPolicy: "own" });
  client(db, "c1", "mgr", "Alpha");
  client(db, "c2", "mgr2", "Other");
  doc(db, { userId: "mgr", costUsd: 0.5, keySource: "owner" });
  doc(db, { userId: "mgr", clientId: "c1", costUsd: 0.25, keySource: "server" });
  doc(db, { userId: "mgr2", clientId: "c2", costUsd: 1, keySource: "server" });
  client(db, "cx", "gone", "Vanished");
  db.update(clients).set({ deletedAt: "2026-12-08T00:00:00.000Z" }).where(eq(clients.id, "cx")).run();
  doc(db, { userId: "gone", clientId: "cx", costUsd: 2, keySource: "server" });
  const state = { principal: session(as) };
  const deps: ReadDeps = {
    db, masterKey, now: () => NOW, principal: async () => state.principal,
    config: getConfig({ AUTH_MODE: "clerk", ENGINE_URL: "http://e", ENGINE_SECRET: "s", MAKOR_MASTER_KEY: masterKey.toString("base64"), DATA_DIR: "/x", NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_x", CLERK_SECRET_KEY: "sk_test_y" }),
  };
  return { db, deps, state };
}
const get = (qs = "") => new Request(`http://x/api/reports${qs}`);
const errOf = async (res: Response) => (await res.json()).error;

describe("GET /api/reports", () => {
  it("a user is 403 OWNER_REQUIRED, an API key SESSION_REQUIRED", async () => {
    const res = await handleOwnerReport(get(), setup("usr").deps);
    expect([res.status, await errOf(res)]).toEqual([403, "OWNER_REQUIRED"]);
    const { deps, state } = setup();
    state.principal = { userId: "mgr", apiKeyId: "k", clientId: null, via: "api" };
    expect(await errOf(await handleOwnerReport(get(), deps))).toBe("SESSION_REQUIRED");
  });
  it("answers the owner's own report for the default period (this month) and the period it used", async () => {
    const body = await (await handleOwnerReport(get(), setup().deps)).json();
    expect(body.period).toEqual({ from: "2026-12-01", to: "2026-12-10" });
    expect(body.own.totals.docs).toBe(1);
    expect(body.clients.map((c: { clientId: string }) => c.clientId)).toEqual(["c1"]);
    expect(body.total.docs).toBe(2);
  });
  it("takes from and to; a malformed or reversed period is 400 INVALID_PERIOD", async () => {
    const { deps } = setup();
    const ok = await handleOwnerReport(get("?from=2026-12-06&to=2026-12-31"), deps);
    expect((await ok.json()).total.docs).toBe(0);
    for (const qs of ["?from=nope", "?to=2026-13-01", "?from=2026-12-09&to=2026-12-01", "?from=2026-02-30"]) {
      const res = await handleOwnerReport(get(qs), deps);
      expect([qs, res.status, await errOf(res)]).toEqual([qs, 400, "INVALID_PERIOD"]);
    }
  });
});

describe("GET /api/reports/documents", () => {
  it("lists the client's documents; own is the owner's own; an unknown client is 404", async () => {
    const { deps } = setup();
    expect((await (await handleOwnerDocuments(get("?client=c1"), deps)).json()).total).toBe(1);
    expect((await (await handleOwnerDocuments(get("?client=own"), deps)).json()).total).toBe(1);
    expect((await handleOwnerDocuments(get("?client=nope"), deps)).status).toBe(404);
  });
  it("manager A asking for manager B's client is 404, and nothing of B's is sent", async () => {
    const res = await handleOwnerDocuments(get("?client=c2"), setup("mgr").deps);
    expect(res.status).toBe(404);
  });
  it("the page number and a bad period are validated", async () => {
    const { deps } = setup();
    expect((await handleOwnerDocuments(get("?client=own&page=7"), deps)).status).toBe(200);
    expect(await errOf(await handleOwnerDocuments(get("?client=own&from=x"), deps))).toBe("INVALID_PERIOD");
  });
  it("a user is 403", async () => {
    expect((await handleOwnerDocuments(get("?client=own"), setup("usr").deps)).status).toBe(403);
  });
});

describe("admin reports", () => {
  it("a manager is 403 ADMIN_REQUIRED on every admin route", async () => {
    const { deps } = setup("mgr");
    for (const res of [await handleAdminOverview(get(), deps), await handleAdminOwnerReport(get(), "mgr", deps), await handleAdminOwnerDocuments(get("?client=own"), "mgr", deps)]) {
      expect([res.status, await errOf(res)]).toEqual([403, "ADMIN_REQUIRED"]);
    }
  });
  it("the overview lists the admin, managers and the deleted manager's group", async () => {
    const body = await (await handleAdminOverview(get(), setup("boss").deps)).json();
    expect(body.owners.map((o: { ownerId: string }) => o.ownerId)).toEqual(["boss", "mgr", "mgr2", "gone"]);
    expect(body.owners.at(-1)).toMatchObject({ deleted: true, email: null });
    expect(body.period).toEqual({ from: "2026-12-01", to: "2026-12-10" });
  });
  it("one owner's report works for another manager and for a deleted manager's id", async () => {
    const { deps } = setup("boss");
    const m = await handleAdminOwnerReport(get(), "mgr2", deps);
    expect(m.status).toBe(200);
    expect((await m.json()).total.docs).toBe(1);
    const gone = await handleAdminOwnerReport(get(), "gone", deps);
    expect(gone.status).toBe(200);
    expect((await gone.json()).total.docs).toBe(1);
  });
  it("an unknown client id, or another owner's client, is 404 on the admin documents route", async () => {
    const { deps } = setup("boss");
    expect((await handleAdminOwnerDocuments(get("?client=nope"), "mgr", deps)).status).toBe(404);
    expect((await handleAdminOwnerDocuments(get("?client=c2"), "mgr", deps)).status).toBe(404);
  });
  it("one owner's documents, for a deleted manager too; a bad period is 400", async () => {
    const { deps } = setup("boss");
    expect((await (await handleAdminOwnerDocuments(get("?client=cx"), "gone", deps)).json()).total).toBe(1);
    expect((await (await handleAdminOwnerDocuments(get("?client=own"), "mgr", deps)).json()).total).toBe(1);
    expect(await errOf(await handleAdminOwnerDocuments(get("?client=own&from=2026-12-09&to=2026-12-01"), "mgr", deps))).toBe("INVALID_PERIOD");
  });
});
