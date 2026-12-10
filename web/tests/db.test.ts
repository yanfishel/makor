import { describe, expect, it, vi } from "vitest";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { openDb } from "@/lib/db";
import { documents, userSettings } from "@/lib/db/schema";
import { startDocument, PENDING_STATUS } from "@/lib/documents";

function tmpDb() {
  return openDb(path.join(mkdtempSync(path.join(tmpdir(), "makor-db-")), "nested", "t.sqlite3"));
}

describe("openDb", () => {
  it("creates the schema and accepts rows", () => {
    const db = tmpDb();
    db.insert(userSettings).values({ userId: "local", updatedAt: "2026-09-06T00:00:00Z" }).run();
    db.insert(documents).values({ id: "d1", userId: "local", createdAt: "2026-09-06T00:00:00Z", status: 200, mode: "local", source: "ui" }).run();
    const rows = db.select().from(documents).all();
    expect(rows).toHaveLength(1);
    expect(rows[0].sefach).toBe(false);
    expect(db.select().from(userSettings).all()[0].storeResults).toBe(false);
  });
  it("is idempotent on an existing file", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "makor-db-"));
    const file = path.join(dir, "t.sqlite3");
    openDb(file);
    expect(() => openDb(file)).not.toThrow();
  });
  it("migration 0006 adds clients and the client/payer columns", () => {
    const db = tmpDb();
    const cols = (table: string) =>
      (db.$client.pragma(`table_info(${table})`) as { name: string }[]).map((c) => c.name);
    expect(cols("users")).toEqual(expect.arrayContaining(["key_policy", "trial_unlimited"]));
    expect(cols("api_keys")).toContain("client_id");
    expect(cols("documents")).toEqual(expect.arrayContaining(["client_id", "key_source"]));
    expect(cols("clients")).toEqual(
      expect.arrayContaining([
        "id",
        "owner_id",
        "name",
        "note",
        "anthropic_key_enc",
        "anthropic_key_last4",
        "created_at",
        "updated_at",
        "deleted_at",
      ]),
    );
  });
  it("0006 on a populated pre-0006 database keeps every row, with the new columns null; the old migrator still starts on it", () => {
    // The release before clients, as a migrations folder: 0000–0005 and a journal that stops there.
    const dir = mkdtempSync(path.join(tmpdir(), "makor-db-old-"));
    const old = path.join(dir, "drizzle");
    mkdirSync(path.join(old, "meta"), { recursive: true });
    const journal = JSON.parse(readFileSync(path.join("drizzle", "meta", "_journal.json"), "utf8")) as { entries: { idx: number; tag: string }[] };
    const before = journal.entries.filter((e) => e.idx <= 5);
    expect(before.map((e) => e.tag).at(-1)).toMatch(/^0005_/);
    writeFileSync(path.join(old, "meta", "_journal.json"), JSON.stringify({ ...journal, entries: before }));
    for (const e of before) copyFileSync(path.join("drizzle", `${e.tag}.sql`), path.join(old, `${e.tag}.sql`));

    const file = path.join(dir, "makor.sqlite3");
    const runOld = () => {
      const sqlite = new Database(file);
      migrate(drizzle(sqlite), { migrationsFolder: old });
      return sqlite;
    };
    const seed = runOld();
    seed.prepare("INSERT INTO users (user_id, role, trial_unlimited, email, created_at, last_seen_at) VALUES (?, ?, 0, ?, ?, ?)")
      .run("a1", "admin", "a@example.com", "2026-11-01T00:00:00.000Z", "2026-11-01T00:00:00.000Z");
    seed.prepare("INSERT INTO users (user_id, role, trial_unlimited, email, created_at, last_seen_at) VALUES (?, ?, 0, ?, ?, ?)")
      .run("u1", "user", "u@example.com", "2026-11-02T00:00:00.000Z", "2026-11-02T00:00:00.000Z");
    seed.prepare("INSERT INTO api_keys (id, user_id, name, prefix, hash, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run("k1", "u1", "ci", "ak_abc", "h1", "2026-11-03T00:00:00.000Z");
    const insertDoc = seed.prepare("INSERT INTO documents (id, user_id, created_at, status, mode, source, cost_usd, result_enc) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    insertDoc.run("d1", "a1", "2026-11-04T00:00:00.000Z", 200, "trial", "ui", 0.02, "enc-a");
    insertDoc.run("d2", "u1", "2026-11-05T00:00:00.000Z", 200, "byok", "api", 0.03, null);
    seed.close();

    const db = openDb(file);
    expect(db.$client.prepare("SELECT user_id, role, key_policy FROM users ORDER BY user_id").all()).toEqual([
      { user_id: "a1", role: "admin", key_policy: null }, { user_id: "u1", role: "user", key_policy: null },
    ]);
    expect(db.$client.prepare("SELECT id, user_id, revoked_at, client_id FROM api_keys").all()).toEqual([
      { id: "k1", user_id: "u1", revoked_at: null, client_id: null },
    ]);
    expect(db.$client.prepare("SELECT id, mode, cost_usd, result_enc, client_id, key_source FROM documents ORDER BY id").all()).toEqual([
      { id: "d1", mode: "trial", cost_usd: 0.02, result_enc: "enc-a", client_id: null, key_source: null },
      { id: "d2", mode: "byok", cost_usd: 0.03, result_enc: null, client_id: null, key_source: null },
    ]);
    db.$client.close();

    // Rolling back: the older release starts on the migrated file, re-applies nothing, and its inserts still fit.
    const rolledBack = runOld();
    expect(rolledBack.prepare("SELECT count(*) AS n FROM __drizzle_migrations").get()).toEqual({ n: 7 });
    // An insert in the old release's shape (it names none of the new columns).
    rolledBack.prepare("INSERT INTO documents (id, user_id, created_at, status, mode, source) VALUES (?, ?, ?, ?, ?, ?)")
      .run("d3", "u1", "2026-12-12T00:00:00.000Z", 200, "trial", "ui");
    expect(rolledBack.prepare("SELECT client_id, key_source FROM documents WHERE id = 'd3'").get()).toEqual({ client_id: null, key_source: null });
    rolledBack.close();
  });
  it("openDb leaves rows alone; the sweep is getDb's job", () => {
    const db = openDb(path.join(mkdtempSync(path.join(tmpdir(), "makor-db-")), "t.sqlite3"));
    startDocument(db, { id: "a", userId: "u", mode: "local", source: "ui", createdAt: "2020-01-01T00:00:00.000Z" });
    expect(db.select().from(documents).all()[0].status).toBe(PENDING_STATUS);
  });
});

describe("getDb", () => {
  it("sweeps stale pending rows once, using DATA_DIR and ENGINE_TIMEOUT_MS from the environment", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "makor-getdb-"));
    const seed = openDb(path.join(dir, "makor.sqlite3"));
    const now = Date.now();
    startDocument(seed, { id: "stale", userId: "u", mode: "local", source: "ui", createdAt: new Date(now - 200_000).toISOString() });
    startDocument(seed, { id: "fresh", userId: "u", mode: "local", source: "ui", createdAt: new Date(now - 30_000).toISOString() });
    const g = globalThis as unknown as { __makorDb?: unknown };
    const saved = { db: g.__makorDb, dataDir: process.env.DATA_DIR, timeout: process.env.ENGINE_TIMEOUT_MS };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      delete g.__makorDb;
      process.env.DATA_DIR = dir;
      process.env.ENGINE_TIMEOUT_MS = "60000"; // window = 120 s: "stale" (200 s) is closed, "fresh" (30 s) kept
      const { getDb } = await import("@/lib/db");
      const db = getDb();
      const rows = Object.fromEntries(db.select().from(documents).all().map((r) => [r.id, r]));
      expect(rows.stale).toMatchObject({ status: 500, errorCode: "INTERRUPTED" });
      expect(rows.fresh.status).toBe(PENDING_STATUS);
      expect(log).toHaveBeenCalledTimes(1);
      expect(getDb()).toBe(db); // cached: a second call neither reopens nor re-sweeps
    } finally {
      g.__makorDb = saved.db;
      if (saved.dataDir === undefined) delete process.env.DATA_DIR; else process.env.DATA_DIR = saved.dataDir;
      if (saved.timeout === undefined) delete process.env.ENGINE_TIMEOUT_MS; else process.env.ENGINE_TIMEOUT_MS = saved.timeout;
      log.mockRestore();
    }
  });
});
