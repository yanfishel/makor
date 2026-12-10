import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import type { AuthMode } from "@/lib/config";
import type { Db } from "@/lib/db";
import { apiKeys, clients, documents, type ClientRow } from "@/lib/db/schema";
import { chooseKey, type KeySource } from "@/lib/mode";
import type { KeyPolicy, Role } from "@/lib/users"; // types only: users.ts imports this module

/** A client as the app lists it — never the encrypted Anthropic key, only its last four characters. */
export interface ClientMeta { id: string; name: string; note: string | null; keyLast4: string | null; createdAt: string; updatedAt: string; deletedAt: string | null }

const toMeta = (r: ClientRow): ClientMeta => ({
  id: r.id, name: r.name, note: r.note, keyLast4: r.anthropicKeyLast4, createdAt: r.createdAt, updatedAt: r.updatedAt, deletedAt: r.deletedAt,
});

/** Names are not unique among an owner's clients: two clients may share one. */
export function createClient(db: Db, ownerId: string, input: { name: string; note: string | null }, now: Date = new Date()): ClientMeta {
  const iso = now.toISOString();
  const row: ClientRow = { id: randomUUID(), ownerId, name: input.name, note: input.note, anthropicKeyEnc: null, anthropicKeyLast4: null, createdAt: iso, updatedAt: iso, deletedAt: null };
  db.insert(clients).values(row).run();
  return toMeta(row);
}

/** The owner's client; a deleted one only with `includeDeleted`. Another owner's id is simply not found. */
export function getClient(db: Db, ownerId: string, id: string, opts: { includeDeleted?: boolean } = {}): ClientRow | undefined {
  const row = db.select().from(clients).where(and(eq(clients.id, id), eq(clients.ownerId, ownerId))).get();
  return row && (opts.includeDeleted || row.deletedAt === null) ? row : undefined;
}

export function listClients(db: Db, ownerId: string, opts: { includeDeleted?: boolean } = {}): ClientMeta[] {
  const where = opts.includeDeleted ? eq(clients.ownerId, ownerId) : and(eq(clients.ownerId, ownerId), isNull(clients.deletedAt));
  return db.select().from(clients).where(where).orderBy(desc(clients.createdAt), desc(clients.id)).all().map(toMeta);
}

export function updateClient(db: Db, ownerId: string, id: string, patch: { name?: string; note?: string | null }, now: Date = new Date()): ClientMeta | undefined {
  const set: Partial<Pick<ClientRow, "name" | "note">> = {};
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.note !== undefined) set.note = patch.note;
  const changed = db.update(clients).set({ ...set, updatedAt: now.toISOString() })
    .where(and(eq(clients.id, id), eq(clients.ownerId, ownerId), isNull(clients.deletedAt))).run().changes;
  return changed > 0 ? toMeta(getClient(db, ownerId, id)!) : undefined;
}

/** Stores the client's already-encrypted Anthropic key. False for an unknown, foreign or deleted client. */
export function setClientKey(db: Db, ownerId: string, id: string, keyEnc: string, last4: string, now: Date = new Date()): boolean {
  return db.update(clients).set({ anthropicKeyEnc: keyEnc, anthropicKeyLast4: last4, updatedAt: now.toISOString() })
    .where(and(eq(clients.id, id), eq(clients.ownerId, ownerId), isNull(clients.deletedAt))).run().changes > 0;
}

export function clearClientKey(db: Db, ownerId: string, id: string, now: Date = new Date()): boolean {
  return db.update(clients).set({ anthropicKeyEnc: null, anthropicKeyLast4: null, updatedAt: now.toISOString() })
    .where(and(eq(clients.id, id), eq(clients.ownerId, ownerId), isNull(clients.deletedAt))).run().changes > 0;
}

/**
 * What deleting a client does, shared by `deleteClient` and `deleteUserData` (the caller owns the
 * transaction): its active keys are revoked, its documents lose their stored result but stay as
 * metadata, its Anthropic key is erased, and `deleted_at` is set. False when it was already deleted.
 */
export function applyClientDeletion(db: Db, clientId: string, now: Date): boolean {
  const iso = now.toISOString();
  const marked = db.update(clients).set({ anthropicKeyEnc: null, anthropicKeyLast4: null, deletedAt: iso, updatedAt: iso })
    .where(and(eq(clients.id, clientId), isNull(clients.deletedAt))).run().changes > 0;
  if (!marked) return false;
  db.update(apiKeys).set({ revokedAt: iso }).where(and(eq(apiKeys.clientId, clientId), isNull(apiKeys.revokedAt))).run();
  db.update(documents).set({ resultEnc: null }).where(eq(documents.clientId, clientId)).run();
  return true;
}

export function deleteClient(db: Db, ownerId: string, id: string, now: Date = new Date()): boolean {
  return db.transaction((tx) => {
    const t = tx as unknown as Db;
    if (!getClient(t, ownerId, id)) return false;
    return applyClientDeletion(t, id, now);
  }, { behavior: "immediate" });
}

/** Who pays for a client's extraction, from `chooseKey`; a refusal (a manager on their own key with none) is "none". */
export function clientPayer(owner: { role: Role; keyPolicy: KeyPolicy | null; hasKey: boolean }, clientHasKey: boolean, authMode: AuthMode): KeySource | "none" {
  const choice = chooseKey({ authMode, role: owner.role, keyPolicy: owner.keyPolicy, ownerHasKey: owner.hasKey, viaClient: true, clientHasKey, trialUsed: 0, trialDocs: 0 });
  return choice.ok ? choice.keySource : "none";
}
