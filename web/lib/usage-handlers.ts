import { AuthError, type Principal } from "@/lib/auth";
import type { Config } from "@/lib/config";
import { decrypt } from "@/lib/crypto";
import type { Db } from "@/lib/db";
import { getClient } from "@/lib/clients";
import { deleteAllResults, deleteDocumentResult, getDocumentResult, listDocuments, pendingWindowMs, trialUsed, usageSummary, type Scope } from "@/lib/documents";
import { apiError, json } from "@/lib/http";
import type { ClerkAdminPort } from "@/lib/invitations";
import { chooseKey, ownKeyInput, type KeyChoice } from "@/lib/mode";
import type { RegistriesDb } from "@/lib/registries/db";
import { getSettings } from "@/lib/settings";
import { getUser } from "@/lib/users";
import type { RateLimiter } from "@/lib/rate-limit";
import { VERSION_HEADER, versionNumber } from "@/lib/version";

export interface ReadDeps { db: Db; config: Config; masterKey: Buffer; principal: (req: Request) => Promise<Principal>; now?: () => Date;
  /** Opened only when an extraction's owner has check_registries on. */
  registriesDb?: () => RegistriesDb;
  /** The /api/v1/* request budget (`readDeps()` passes the process's one); absent = no limit. */
  limiter?: RateLimiter;
  /** Clerk's admin calls (invitations, account deletion); absent in none mode. */
  clerkAdmin?: ClerkAdminPort }

export async function withPrincipal(request: Request, deps: { principal: ReadDeps["principal"] }, fn: (p: Principal) => Promise<Response> | Response): Promise<Response> {
  try {
    return await fn(await deps.principal(request));
  } catch (err) {
    if (err instanceof AuthError) return apiError(err.status, err.code, err.message);
    throw err;
  }
}

/** Which per-minute budget a /api/v1 request spends: the registries search has its own, lower one; the rates their own. */
export type ApiBucket = "api" | "search" | "rates";

const BUCKET_LIMIT: Record<ApiBucket, (c: Config) => number> = {
  api: (c) => c.apiRateLimitPerMin,
  search: (c) => c.apiSearchRateLimitPerMin,
  rates: (c) => c.apiRatesRateLimitPerMin,
};

/** A 429 when `principal` has spent `bucket`'s budget, else null — after authentication, so a bad token spends nothing. */
export function rateLimited(deps: ReadDeps, principal: Principal, bucket: ApiBucket): Response | null {
  const limit = BUCKET_LIMIT[bucket](deps.config);
  if (!deps.limiter || limit === 0) return null;
  const who = principal.apiKeyId ? `key:${principal.apiKeyId}` : `user:${principal.userId}`;
  const taken = deps.limiter.take(`${bucket}:${who}`, limit);
  if (taken.ok) return null;
  return json(429, { error: "RATE_LIMITED", detail: `At most ${limit} requests a minute — retry in ${taken.retryAfterSec} s`, retry_after: taken.retryAfterSec }, { "Retry-After": String(taken.retryAfterSec) });
}

/**
 * withPrincipal for a /api/v1 route: the principal, then its request budget, then the handler. Every answer past
 * authentication names the running release, a 429 included; a 401 does not — a stranger is not told what runs here.
 */
export function withApiPrincipal(request: Request, deps: ReadDeps, bucket: ApiBucket, fn: (p: Principal) => Promise<Response> | Response): Promise<Response> {
  return withPrincipal(request, deps, async (p) => {
    const response = rateLimited(deps, p, bucket) ?? (await fn(p));
    response.headers.set(VERSION_HEADER, versionNumber(deps.config.version));
    return response;
  });
}

/**
 * The capped trial's counter: reported while the account is on the trial, spent or not (a spent trial is 0, never null);
 * null for every other payer and for a refusal that is not the trial's. The one rule, so every answer shares it.
 */
export function trialRemaining(choice: KeyChoice, trialDocs: number, used: number): number | null {
  const onTrial = choice.ok ? choice.keySource === "trial" : choice.refuse === "TRIAL_EXHAUSTED";
  return onTrial ? Math.max(trialDocs - used, 0) : null;
}

/** Who pays for `p`'s next document: the owner's own request, or — with a client key — the client's. */
export function currentMode(deps: ReadDeps, p: { userId: string; clientId?: string | null }) {
  const userId = p.userId;
  const now = (deps.now ?? (() => new Date()))();
  const settings = getSettings(deps.db, userId);
  const used = trialUsed(deps.db, userId, now, pendingWindowMs(deps.config.engineTimeoutMs));
  const client = p.clientId ? getClient(deps.db, userId, p.clientId) : undefined;
  const choice = chooseKey(ownKeyInput({
    authMode: deps.config.authMode, user: getUser(deps.db, userId), ownerHasKey: Boolean(settings.anthropicKeyEnc), trialUsed: used, trialDocs: deps.config.trialDocs,
    viaClient: Boolean(p.clientId), clientHasKey: Boolean(client?.anthropicKeyEnc),
  }));
  const remaining = trialRemaining(choice, deps.config.trialDocs, used);
  return { settings, used, choice, remaining, now };
}

/** The documents a principal sees: the owner's own, or one client's. */
const scopeOf = (p: Principal): Scope => ({ userId: p.userId, clientId: p.clientId });

export const handleUsage = (request: Request, deps: ReadDeps) => withApiPrincipal(request, deps, "api", (p) => {
  const { used, choice, remaining, now } = currentMode(deps, p);
  const s = usageSummary(deps.db, scopeOf(p), pendingWindowMs(deps.config.engineTimeoutMs), now);
  // A refusal (spent trial, an own-key manager without a key) is still reported as "trial": the next call would not be paid by any key.
  const mode = choice.ok ? choice.mode : "trial";
  const source = choice.ok ? choice.keySource : null;
  // The trial belongs to the account itself: a client key reports none of it.
  const onClient = p.clientId !== null;
  return json(200, { mode, trial_docs: onClient ? null : deps.config.trialDocs, trial_used: onClient ? null : used, trial_remaining: onClient ? null : remaining, unlimited: source === "server", byok: source === "owner" || source === "client" || (source === "local" && choice.ok && choice.send !== null),
    month: s.month, docs_this_month: s.docsThisMonth, ok_this_month: s.okThisMonth, failed_this_month: s.failedThisMonth, total: s.total });
});

export const handleListDocuments = (request: Request, deps: ReadDeps) => withApiPrincipal(request, deps, "api", (p) => {
  const url = new URL(request.url);
  const limit = Number(url.searchParams.get("limit") ?? 50);
  const offset = Number(url.searchParams.get("offset") ?? 0);
  return json(200, listDocuments(deps.db, scopeOf(p), { limit: Number.isFinite(limit) ? limit : 50, offset: Number.isFinite(offset) ? offset : 0 }));
});

export const handleGetDocument = (request: Request, id: string, deps: ReadDeps) => withApiPrincipal(request, deps, "api", (p) => {
  const { found, resultEnc } = getDocumentResult(deps.db, scopeOf(p), id);
  if (!found) return apiError(404, "NOT_FOUND");
  if (!resultEnc) return apiError(404, "NOT_STORED", "This document's result was not stored (see settings → store results)");
  try {
    return new Response(decrypt(resultEnc, deps.masterKey), { status: 200, headers: { "content-type": "application/json" } });
  } catch {
    return apiError(500, "KEY_DECRYPT_FAILED", "Stored result cannot be decrypted — the master key changed");
  }
});

export const handleDeleteDocument = (request: Request, id: string, deps: ReadDeps) => withApiPrincipal(request, deps, "api", (p) =>
  deleteDocumentResult(deps.db, scopeOf(p), id) ? new Response(null, { status: 204 }) : apiError(404, "NOT_FOUND"));

export const handleDeleteAllResults = (request: Request, deps: ReadDeps) => withApiPrincipal(request, deps, "api", (p) =>
  json(200, { deleted: deleteAllResults(deps.db, scopeOf(p)) }));
