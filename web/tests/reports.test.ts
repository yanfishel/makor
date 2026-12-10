import { describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { openDb, type Db } from "@/lib/db";
import { apiKeys, clients, documents, users } from "@/lib/db/schema";
import { adminOverview, defaultPeriod, isReportOwner, ownerReport, reportDocuments } from "@/lib/reports";

const db = () => openDb(path.join(mkdtempSync(path.join(tmpdir(), "makor-rp-")), "t.sqlite3"));
const PERIOD = { from: "2026-12-01", to: "2026-12-31" };

let n = 0;
function doc(d: Db, o: Partial<typeof documents.$inferInsert> & { userId: string }) {
  d.insert(documents).values({
    id: `d${++n}`, createdAt: "2026-12-05T10:00:00.000Z", status: 200, mode: "byok", source: "api",
    tokensIn: 0, tokensOut: 0, tokensCached: 0, latencyMs: 1, costUsd: null, ...o,
  }).run();
}
function client(d: Db, id: string, ownerId: string, name: string, deleted = false) {
  d.insert(clients).values({ id, ownerId, name, note: null, anthropicKeyEnc: null, anthropicKeyLast4: null, createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", deletedAt: deleted ? "2026-12-08T00:00:00.000Z" : null }).run();
}
function user(d: Db, userId: string, role: string, email: string | null, keyPolicy: string | null = null) {
  d.insert(users).values({ userId, role, email, keyPolicy, createdAt: "2026-11-01T00:00:00.000Z", lastSeenAt: "2026-11-01T00:00:00.000Z" }).run();
}

function seed() {
  const d = db();
  user(d, "m1", "manager", "m1@example.com", "server");
  client(d, "c1", "m1", "Alpha");
  client(d, "c2", "m1", "Beta", true);
  client(d, "c3", "m1", "Gamma");           // no rows in the period
  client(d, "c4", "m1", "Old", true);       // deleted, no rows in the period: hidden
  // own: one priced ok, one pending, last month (excluded)
  doc(d, { userId: "m1", tokensIn: 100, tokensOut: 10, tokensCached: 5, costUsd: 0.5, keySource: "owner" });
  doc(d, { userId: "m1", status: 102, createdAt: "2026-12-06T10:00:00.000Z", keySource: "owner" });
  doc(d, { userId: "m1", createdAt: "2026-11-30T23:59:59.999Z", tokensIn: 999, costUsd: 9, keySource: "owner" });
  // c1: ok priced (server), ok unpriced (client), failed (null source and mode byok: the owner's bucket), a row on the last day
  doc(d, { userId: "m1", clientId: "c1", tokensIn: 200, tokensOut: 20, tokensCached: 10, costUsd: 0.25, keySource: "server" });
  doc(d, { userId: "m1", clientId: "c1", createdAt: "2026-12-07T10:00:00.000Z", tokensIn: 50, tokensOut: 5, keySource: "client" });
  doc(d, { userId: "m1", clientId: "c1", status: 500, createdAt: "2026-12-08T10:00:00.000Z", tokensIn: 7, keySource: null });
  doc(d, { userId: "m1", clientId: "c1", createdAt: "2026-12-31T23:59:59.999Z", costUsd: 0.25, keySource: "server" });
  // c2 (deleted): counted in the period
  doc(d, { userId: "m1", clientId: "c2", createdAt: "2026-12-02T10:00:00.000Z", tokensIn: 1, costUsd: 1, keySource: "client" });
  // a plain user, and a vanished manager with a client document
  user(d, "u1", "user", "u1@example.com");
  doc(d, { userId: "u1", costUsd: 3, keySource: "trial" });
  doc(d, { userId: "gone", clientId: "cx", costUsd: 2, keySource: "server", createdAt: "2026-12-09T10:00:00.000Z" });
  user(d, "a1", "admin", "a@example.com");
  user(d, "m2", "manager", "m2@example.com");
  return d;
}

describe("ownerReport", () => {
  it("fills every Totals field for own, each client and the total; the period excludes last month", () => {
    const r = ownerReport(seed(), "m1", PERIOD);
    expect(r.own.clientId).toBeNull();
    expect(r.own.totals).toEqual({
      docs: 2, ok: 1, failed: 0, pending: 1, tokensIn: 100, tokensOut: 10, tokensCached: 5, costUsd: 0.5, unpriced: 0,
      byPayer: { owner: { docs: 2, costUsd: 0.5 } },
    });
    expect(r.own.lastDocumentAt).toBe("2026-12-06T10:00:00.000Z");
    const c1 = r.clients.find((c) => c.clientId === "c1")!;
    expect(c1).toMatchObject({ name: "Alpha", deleted: false, lastDocumentAt: "2026-12-31T23:59:59.999Z" });
    expect(c1.totals).toEqual({
      docs: 4, ok: 3, failed: 1, pending: 0, tokensIn: 257, tokensOut: 25, tokensCached: 10, costUsd: 0.5, unpriced: 1,
      byPayer: { server: { docs: 2, costUsd: 0.5 }, client: { docs: 1, costUsd: null }, owner: { docs: 1, costUsd: null } },
    });
    const c2 = r.clients.find((c) => c.clientId === "c2")!;
    expect(c2).toMatchObject({ name: "Beta", deleted: true });
    expect(c2.totals).toMatchObject({ docs: 1, costUsd: 1, unpriced: 0, byPayer: { client: { docs: 1, costUsd: 1 } } });
    expect(r.total).toEqual({
      docs: 7, ok: 5, failed: 1, pending: 1, tokensIn: 358, tokensOut: 35, tokensCached: 15, costUsd: 2, unpriced: 1,
      byPayer: { owner: { docs: 3, costUsd: 0.5 }, server: { docs: 2, costUsd: 0.5 }, client: { docs: 2, costUsd: 1 } },
    });
  });
  it("lists a live client with no rows (zeros, null cost) and hides a deleted one with none", () => {
    const r = ownerReport(seed(), "m1", PERIOD);
    expect(r.clients.map((c) => c.clientId).sort()).toEqual(["c1", "c2", "c3"]);
    expect(r.clients.find((c) => c.clientId === "c3")).toMatchObject({
      lastDocumentAt: null, totals: { docs: 0, costUsd: null, unpriced: 0, byPayer: {} },
    });
  });
  it("shows a row with no key_source (pre-migration, or a refusal) under its mode: trial, byok = the owner's key, local", () => {
    const d = db();
    doc(d, { userId: "o", mode: "trial", keySource: null, costUsd: 0.5 });
    doc(d, { userId: "o", mode: "byok", keySource: null, costUsd: 0.25 });
    doc(d, { userId: "o", mode: "local", keySource: null });
    doc(d, { userId: "o", mode: "trial", status: 402, errorCode: "TRIAL_EXHAUSTED", keySource: null });
    doc(d, { userId: "o", mode: "something-else", keySource: null });
    doc(d, { userId: "o", mode: "trial", keySource: "server", costUsd: 1 });
    expect(ownerReport(d, "o", PERIOD).own.totals.byPayer).toEqual({
      trial: { docs: 2, costUsd: 0.5 }, owner: { docs: 1, costUsd: 0.25 }, local: { docs: 1, costUsd: null },
      unknown: { docs: 1, costUsd: null }, server: { docs: 1, costUsd: 1 },
    });
  });
  it("an empty period gives zero totals and a null cost", () => {
    const r = ownerReport(seed(), "m1", { from: "2025-01-01", to: "2025-01-31" });
    expect(r.total).toMatchObject({ docs: 0, costUsd: null });
    expect(r.own.lastDocumentAt).toBeNull();
  });
});

describe("reportDocuments", () => {
  it("is metadata only, scoped and paged, newest first, with the key name and payer", () => {
    const d = seed();
    d.insert(apiKeys).values({ id: "k1", userId: "m1", name: "Alpha key", prefix: "ak_x", hash: "h", createdAt: "2026-11-01T00:00:00.000Z", clientId: "c1" }).run();
    doc(d, { userId: "m1", clientId: "c1", apiKeyId: "k1", createdAt: "2026-12-20T10:00:00.000Z", keySource: "server", costUsd: 0.1, tokensIn: 3, resultEnc: "SECRET" });
    const r = reportDocuments(d, { userId: "m1", clientId: "c1" }, PERIOD, 1);
    expect(r.total).toBe(5);
    expect(r.items[0]).toMatchObject({ createdAt: "2026-12-31T23:59:59.999Z" });
    const withKey = r.items.find((i) => i.keyName === "Alpha key")!;
    expect(withKey).toMatchObject({ payer: "server", tokensIn: 3, costUsd: 0.1 });
    expect(r.items.find((i) => i.status === 500)).toMatchObject({ payer: "owner" }); // key_source null, mode byok
    for (const i of r.items) {
      expect(i).not.toHaveProperty("hasResult");
      expect(i).not.toHaveProperty("resultEnc");
      // Data minimisation: nothing a report column does not render reaches the browser — above all no
      // registries summary of a client's document. (mode is read only to resolve the payer.)
      for (const k of ["registries", "sefach", "mode", "source", "latencyMs", "keySource"]) expect(i).not.toHaveProperty(k);
    }
    expect(Object.keys(withKey).sort()).toEqual(
      ["backend", "costUsd", "createdAt", "docType", "errorCode", "id", "keyName", "model", "payer", "status", "tokensCached", "tokensIn", "tokensOut", "verdict"]);
    expect(JSON.stringify(r)).not.toContain("SECRET");
    expect(reportDocuments(d, { userId: "m1", clientId: null }, PERIOD, 1).total).toBe(2);
    expect(reportDocuments(d, { userId: "m1", clientId: "c1" }, PERIOD, 99).page).toBe(1);
  });
  it("pages by 20", () => {
    const d = db();
    for (let i = 0; i < 25; i++) doc(d, { userId: "u" });
    const p2 = reportDocuments(d, { userId: "u", clientId: null }, PERIOD, 2);
    expect(p2.items).toHaveLength(5);
    expect(p2.page).toBe(2);
  });
});

describe("adminOverview", () => {
  it("lists the admin and every manager, a vanished owner as deleted, never plain users", () => {
    const r = adminOverview(seed(), PERIOD);
    expect(r.owners.map((o) => o.ownerId).sort()).toEqual(["a1", "gone", "m1", "m2"]);
    const m1 = r.owners.find((o) => o.ownerId === "m1")!;
    expect(m1).toMatchObject({ email: "m1@example.com", role: "manager", keyPolicy: "server", deleted: false, clients: 2 });
    expect(m1.total.docs).toBe(7);
    expect(m1.total.costUsd).toBe(2);
    expect(r.owners.find((o) => o.ownerId === "m2")).toMatchObject({ clients: 0, total: { docs: 0, costUsd: null } });
    expect(r.owners.find((o) => o.ownerId === "gone")).toMatchObject({ email: null, role: null, keyPolicy: null, deleted: true });
    expect(r.total.docs).toBe(8);
    expect(r.total.costUsd).toBe(4);
    expect(r.total.byPayer.trial).toBeUndefined();
  });
});

describe("adminOverview and a demoted manager", () => {
  it("lists a role-user owner of clients with their totals and counts them in the total", () => {
    const d = seed();
    user(d, "u2", "user", "u2@example.com");
    client(d, "c9", "u2", "Demoted's client");
    doc(d, { userId: "u2", clientId: "c9", costUsd: 5, keySource: "server", tokensIn: 4 });
    const r = adminOverview(d, PERIOD);
    expect(r.owners.map((o) => o.ownerId).sort()).toEqual(["a1", "gone", "m1", "m2", "u2"]);
    expect(r.owners.find((o) => o.ownerId === "u2")).toMatchObject({ role: "user", deleted: false, clients: 1, total: { docs: 1, costUsd: 5, tokensIn: 4 } });
    expect(r.owners.find((o) => o.ownerId === "u1")).toBeUndefined();
    expect(r.total.docs).toBe(9);
    expect(r.total.costUsd).toBe(9);
  });
});

describe("period bounds", () => {
  it("leaves out a row at the first instant of the next month", () => {
    const d = seed();
    doc(d, { userId: "m1", createdAt: "2027-01-01T00:00:00.000Z", tokensIn: 1000, costUsd: 7, keySource: "owner" });
    expect(ownerReport(d, "m1", PERIOD).total).toMatchObject({ docs: 7, costUsd: 2 });
  });
});

describe("adminOverview without any client", () => {
  it("lists the admin and the managers on a database with no clients at all", () => {
    const d = db();
    user(d, "a1", "admin", "a@example.com");
    user(d, "m1", "manager", "m1@example.com", "server");
    doc(d, { userId: "a1", costUsd: 1, keySource: "server" });
    const r = adminOverview(d, PERIOD);
    expect(r.owners.map((o) => o.ownerId)).toEqual(["a1", "m1"]);
    expect(r.total).toMatchObject({ docs: 1, costUsd: 1 });
  });
});

describe("isReportOwner", () => {
  it("knows a user, a deleted manager with clients or client documents, and nobody else", () => {
    const d = seed();
    client(d, "cz", "gone2", "Orphan", true);
    expect(isReportOwner(d, "m1")).toBe(true);
    expect(isReportOwner(d, "u1")).toBe(true);
    expect(isReportOwner(d, "gone")).toBe(true);
    expect(isReportOwner(d, "gone2")).toBe(true);
    expect(isReportOwner(d, "typo")).toBe(false);
  });
});

describe("defaultPeriod", () => {
  it("is the first of this UTC month to today", () => {
    expect(defaultPeriod(new Date("2026-12-11T23:30:00Z"))).toEqual({ from: "2026-12-01", to: "2026-12-11" });
  });
});
