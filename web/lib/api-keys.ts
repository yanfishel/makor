import { createHash, randomBytes, randomUUID } from "node:crypto";
import { desc, eq, and, isNull, count, type SQL } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { apiKeys, clients } from "@/lib/db/schema";

export const API_KEY_RE = /^ak_[A-Za-z0-9_-]{32,}$/;

export function isApiKeyToken(token: string): boolean {
  return API_KEY_RE.test(token);
}

/** Keys are stored hashed; the plain token is shown once at creation (plan 2). */
export function hashApiKey(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function generateApiKey(): { token: string; prefix: string; hash: string } {
  const token = "ak_" + randomBytes(32).toString("base64url");
  return { token, prefix: token.slice(0, 8), hash: hashApiKey(token) };
}

export interface ApiKeyMeta { id: string; name: string; prefix: string; createdAt: string; lastUsedAt: string | null; revokedAt: string | null }
const META = { id: apiKeys.id, name: apiKeys.name, prefix: apiKeys.prefix, createdAt: apiKeys.createdAt, lastUsedAt: apiKeys.lastUsedAt, revokedAt: apiKeys.revokedAt };

export function createApiKey(db: Db, userId: string, name: string, now: Date = new Date(), clientId: string | null = null): { token: string; key: ApiKeyMeta } {
  const { token, prefix, hash } = generateApiKey();
  const key: ApiKeyMeta = { id: randomUUID(), name, prefix, createdAt: now.toISOString(), lastUsedAt: null, revokedAt: null };
  db.insert(apiKeys).values({ ...key, userId, hash, clientId }).run();
  return { token, key };
}

/** A user's keys, or one client's: `clientId` null means the account's own keys only. */
const scope = (userId: string, clientId: string | null): SQL | undefined =>
  and(eq(apiKeys.userId, userId), clientId === null ? isNull(apiKeys.clientId) : eq(apiKeys.clientId, clientId));

export function listApiKeys(db: Db, userId: string, clientId: string | null = null): ApiKeyMeta[] {
  return db.select(META).from(apiKeys).where(scope(userId, clientId)).orderBy(desc(apiKeys.createdAt), desc(apiKeys.id)).all();
}

/** A key on an owner's list: whose it is — the account's own (clientId null) or a client's, by name (a deleted client's
 * keys stay listed, revoked with it). */
export type OwnerKeyMeta = ApiKeyMeta & { clientId: string | null; clientName: string | null; clientDeleted: boolean };

/** An admin's or manager's keys page: their own keys and every client's, newest first. */
export function listOwnerKeys(db: Db, userId: string): OwnerKeyMeta[] {
  return db.select({ ...META, clientId: apiKeys.clientId, clientName: clients.name, clientDeletedAt: clients.deletedAt })
    .from(apiKeys).leftJoin(clients, and(eq(clients.id, apiKeys.clientId), eq(clients.ownerId, userId))).where(eq(apiKeys.userId, userId))
    .orderBy(desc(apiKeys.createdAt), desc(apiKeys.id)).all()
    .map(({ clientDeletedAt, ...k }) => ({ ...k, clientName: k.clientId ? k.clientName : null, clientDeleted: Boolean(k.clientId && clientDeletedAt) }));
}

export function activeKeyCount(db: Db, userId: string, clientId: string | null = null): number {
  return db.select({ n: count() }).from(apiKeys).where(and(scope(userId, clientId), isNull(apiKeys.revokedAt))).get()?.n ?? 0;
}

/** Revokes within one scope: the account's own keys (`clientId` null) or one client's — a route for one cannot reach the other's. */
export function revokeApiKey(db: Db, userId: string, id: string, now: Date = new Date(), clientId: string | null = null): boolean {
  return db.update(apiKeys).set({ revokedAt: now.toISOString() })
    .where(and(eq(apiKeys.id, id), scope(userId, clientId), isNull(apiKeys.revokedAt))).run().changes > 0;
}
