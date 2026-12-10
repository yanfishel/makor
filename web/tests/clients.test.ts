import { describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { openDb } from "@/lib/db";
import { documents } from "@/lib/db/schema";
import { recordDocument } from "@/lib/documents";
import { createApiKey, activeKeyCount, listApiKeys } from "@/lib/api-keys";
import { clearClientKey, clientPayer, createClient, deleteClient, getClient, listClients, setClientKey, updateClient } from "@/lib/clients";

const T0 = new Date("2026-12-10T00:00:00Z");
const T1 = new Date("2026-12-10T01:00:00Z");
const db = () => openDb(path.join(mkdtempSync(path.join(tmpdir(), "makor-cl-")), "t.sqlite3"));

describe("clients", () => {
  it("creates, lists newest first and scopes by owner; meta never carries the key", () => {
    const d = db();
    const a = createClient(d, "o1", { name: "A", note: "n" }, T0);
    const b = createClient(d, "o1", { name: "B", note: null }, T1);
    createClient(d, "o2", { name: "X", note: null }, T0);
    expect(a).toMatchObject({ name: "A", note: "n", keyLast4: null, deletedAt: null, createdAt: T0.toISOString(), updatedAt: T0.toISOString() });
    expect(listClients(d, "o1").map((c) => c.id)).toEqual([b.id, a.id]);
    expect(getClient(d, "o2", a.id)).toBeUndefined();
    setClientKey(d, "o1", a.id, "ENC", "abcd", T1);
    expect(JSON.stringify(listClients(d, "o1"))).not.toContain("ENC");
    expect(listClients(d, "o1").find((c) => c.id === a.id)?.keyLast4).toBe("abcd");
  });
  it("updates name and note; unknown, foreign and deleted ones give undefined", () => {
    const d = db();
    const a = createClient(d, "o1", { name: "A", note: "n" }, T0);
    expect(updateClient(d, "o1", a.id, { name: "A2", note: null }, T1)).toMatchObject({ name: "A2", note: null, updatedAt: T1.toISOString() });
    expect(updateClient(d, "o1", a.id, { name: "A3" }, T1)).toMatchObject({ name: "A3", note: null });
    expect(updateClient(d, "o2", a.id, { name: "z" }, T1)).toBeUndefined();
    deleteClient(d, "o1", a.id, T1);
    expect(updateClient(d, "o1", a.id, { name: "z" }, T1)).toBeUndefined();
  });
  it("sets and clears the key", () => {
    const d = db();
    const a = createClient(d, "o1", { name: "A", note: null }, T0);
    expect(setClientKey(d, "o1", a.id, "ENC", "1234", T1)).toBe(true);
    expect(getClient(d, "o1", a.id)).toMatchObject({ anthropicKeyEnc: "ENC", anthropicKeyLast4: "1234" });
    expect(clearClientKey(d, "o1", a.id, T1)).toBe(true);
    expect(getClient(d, "o1", a.id)).toMatchObject({ anthropicKeyEnc: null, anthropicKeyLast4: null });
    expect(setClientKey(d, "o2", a.id, "E", "1", T1)).toBe(false);
  });
  it("deleteClient revokes keys, clears results of that client only, erases the key, keeps rows", () => {
    const d = db();
    const a = createClient(d, "o1", { name: "A", note: null }, T0);
    const b = createClient(d, "o1", { name: "B", note: null }, T0);
    setClientKey(d, "o1", a.id, "ENC", "1234", T0);
    createApiKey(d, "o1", "own", T0);
    createApiKey(d, "o1", "ca", T0, a.id);
    createApiKey(d, "o1", "cb", T0, b.id);
    const base = { userId: "o1", createdAt: "2026-12-01T00:00:00Z", status: 200, mode: "byok", source: "api", resultEnc: "enc" };
    recordDocument(d, { id: "own", ...base });
    recordDocument(d, { id: "da", ...base, clientId: a.id });
    recordDocument(d, { id: "db", ...base, clientId: b.id });
    expect(deleteClient(d, "o2", a.id, T1)).toBe(false);
    expect(deleteClient(d, "o1", a.id, T1)).toBe(true);
    expect(deleteClient(d, "o1", a.id, T1)).toBe(false);
    expect(getClient(d, "o1", a.id)).toBeUndefined();
    expect(getClient(d, "o1", a.id, { includeDeleted: true })).toMatchObject({ anthropicKeyEnc: null, anthropicKeyLast4: null, deletedAt: T1.toISOString() });
    expect(listClients(d, "o1").map((c) => c.id)).toEqual([b.id]);
    expect(listClients(d, "o1", { includeDeleted: true })).toHaveLength(2);
    expect(Object.fromEntries(d.select().from(documents).all().map((r) => [r.id, r.resultEnc]))).toEqual({ own: "enc", da: null, db: "enc" });
    expect(activeKeyCount(d, "o1", a.id)).toBe(0);
    expect(activeKeyCount(d, "o1", b.id)).toBe(1);
    expect(activeKeyCount(d, "o1")).toBe(1);
    expect(listApiKeys(d, "o1", a.id)[0].revokedAt).toBe(T1.toISOString());
  });
  it("clientPayer", () => {
    expect(clientPayer({ role: "manager", keyPolicy: "server", hasKey: false }, false, "clerk")).toBe("server");
    expect(clientPayer({ role: "manager", keyPolicy: "own", hasKey: false }, false, "clerk")).toBe("none");
    expect(clientPayer({ role: "manager", keyPolicy: "own", hasKey: false }, true, "clerk")).toBe("client");
    expect(clientPayer({ role: "admin", keyPolicy: null, hasKey: false }, true, "clerk")).toBe("client");
  });
});
