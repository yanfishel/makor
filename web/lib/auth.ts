import { eq } from "drizzle-orm";
import { getConfig, type AuthMode } from "@/lib/config";
import { getDb, type Db } from "@/lib/db";
import { apiKeys, clients, users } from "@/lib/db/schema";
import { hashApiKey, isApiKeyToken } from "@/lib/api-keys";
import type { AccountEmail } from "@/lib/invitations";
import { sameOriginAllowed } from "@/lib/same-origin";
import { isOwnerRole, registerSessionUser } from "@/lib/users";

export type Principal = { userId: string; apiKeyId: string | null; clientId: string | null; via: "session" | "api" };

export type AuthCode = "TOKEN_INVALID" | "UNAUTHENTICATED" | "INVITE_REQUIRED" | "ORIGIN_FORBIDDEN";

export class AuthError extends Error {
  /** 401 when the caller is unknown; 403 for a signed-in account the app does not admit or a request another site sent. */
  readonly status: 401 | 403;
  constructor(readonly code: AuthCode, message: string) {
    super(message);
    this.status = code === "INVITE_REQUIRED" || code === "ORIGIN_FORBIDDEN" ? 403 : 401;
  }
}

/**
 * Who is calling. Bearer ak_ keys first (they work in every mode), then the mode's session. The CSRF check
 * lives here because every API route resolves its caller here: a new route cannot forget it, and a key,
 * which no browser attaches by itself, never reaches it.
 */
export async function getPrincipal(
  request: Request,
  deps: { db?: Db; authMode?: AuthMode; sessionUserId?: () => Promise<string | null>; userEmails?: (id: string) => Promise<AccountEmail[]>; adminEmail?: string | null; siteUrl?: string; now?: () => Date } = {},
): Promise<Principal> {
  const authMode = deps.authMode ?? getConfig().authMode;
  const header = request.headers.get("authorization");
  if (header) {
    const token = header.replace(/^Bearer\s+/i, "").trim();
    if (!isApiKeyToken(token)) throw new AuthError("TOKEN_INVALID", "Malformed API key");
    const db = deps.db ?? getDb();
    // Inner join `users`: a key survives its owner's row (deleteUserData removes the key too,
    // but a stray key must still never resolve to a user who no longer exists).
    const row = db.select({ id: apiKeys.id, userId: apiKeys.userId, revokedAt: apiKeys.revokedAt, clientId: apiKeys.clientId, role: users.role })
      .from(apiKeys).innerJoin(users, eq(users.userId, apiKeys.userId)).where(eq(apiKeys.hash, hashApiKey(token))).get();
    if (!row || row.revokedAt) throw new AuthError("TOKEN_INVALID", "Unknown or revoked API key");
    // A client key works only while its client exists and is live, and its owner is still an admin or
    // manager (a demoted manager's client keys sleep; re-promotion wakes them — a revoked key stays dead).
    if (row.clientId !== null) {
      const client = db.select({ ownerId: clients.ownerId, deletedAt: clients.deletedAt }).from(clients).where(eq(clients.id, row.clientId)).get();
      if (!client || client.deletedAt !== null || client.ownerId !== row.userId || !isOwnerRole(row.role)) throw new AuthError("TOKEN_INVALID", "Unknown or revoked API key");
    }
    db.update(apiKeys).set({ lastUsedAt: new Date().toISOString() }).where(eq(apiKeys.id, row.id)).run();
    return { userId: row.userId, apiKeyId: row.id, clientId: row.clientId, via: "api" };
  }
  const now = (deps.now ?? (() => new Date()))();
  const requireSameOrigin = () => {
    if (!sameOriginAllowed(request, authMode, deps.siteUrl ?? getConfig().siteUrl)) throw new AuthError("ORIGIN_FORBIDDEN", "This request did not come from the site's own pages (NEXT_PUBLIC_SITE_URL); scripts use an API key");
  };
  if (authMode === "none") {
    requireSameOrigin();
    await registerSessionUser(deps.db ?? getDb(), "local", null, now);
    return { userId: "local", apiKeyId: null, clientId: null, via: "session" };
  }
  // Dynamic import: @clerk/nextjs/server never enters the none-mode or test import graph.
  let lookup = deps.sessionUserId;
  let userEmails = deps.userEmails ?? null;
  if (!lookup) {
    const clerk = await import("@/lib/clerk-session");
    lookup = clerk.clerkSessionUserId;
    userEmails ??= clerk.clerkUserEmails;
  }
  const userId = await lookup();
  if (!userId) throw new AuthError("UNAUTHENTICATED", "Sign in required");
  requireSameOrigin();
  const access = { adminEmail: deps.adminEmail !== undefined ? deps.adminEmail : getConfig().adminEmail, userEmails: userEmails ?? (async () => []) };
  if (!(await registerSessionUser(deps.db ?? getDb(), userId, access, now))) throw new AuthError("INVITE_REQUIRED", "Makor accounts are by invitation");
  return { userId, apiKeyId: null, clientId: null, via: "session" };
}
