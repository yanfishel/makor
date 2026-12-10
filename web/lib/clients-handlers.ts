import { encrypt } from "@/lib/crypto";
import { createApiKey, activeKeyCount, listApiKeys, revokeApiKey } from "@/lib/api-keys";
import { clearClientKey, clientPayer, createClient, deleteClient, getClient, listClients, setClientKey, updateClient, type ClientMeta } from "@/lib/clients";
import { apiError, json, readJson } from "@/lib/http";
import { MAX_ACTIVE_KEYS, requireSession } from "@/lib/keys-handlers";
import { getSettings, verifyAnthropicKey } from "@/lib/settings";
import { getUser, isOwnerRole, type KeyPolicy, type Role } from "@/lib/users";
import type { Principal } from "@/lib/auth";
import type { ReadDeps } from "@/lib/usage-handlers";

export interface ClientsDeps extends ReadDeps { fetchImpl?: typeof fetch }
const now = (d: ReadDeps) => (d.now ?? (() => new Date()))();
const NAME_MAX = 64;
const NOTE_MAX = 500;

/** The signed-in admin or manager; a plain user is 403 OWNER_REQUIRED, an API key SESSION_REQUIRED. */
export const requireOwner = (request: Request, deps: ReadDeps, fn: (p: Principal) => Promise<Response> | Response) =>
  requireSession(request, deps, (p) => {
    const user = getUser(deps.db, p.userId);
    return user && isOwnerRole(user.role) ? fn(p) : apiError(403, "OWNER_REQUIRED", "Only an admin or a manager manages clients");
  });

/** A client as the app lists it: its meta, who pays for its extractions, and its active key count. */
function item(deps: ReadDeps, ownerId: string, meta: ClientMeta) {
  const owner = getUser(deps.db, ownerId)!;
  const hasKey = Boolean(getSettings(deps.db, ownerId).anthropicKeyEnc);
  return { ...meta, payer: clientPayer({ role: owner.role as Role, keyPolicy: owner.keyPolicy as KeyPolicy | null, hasKey }, meta.keyLast4 !== null, deps.config.authMode), activeKeys: activeKeyCount(deps.db, ownerId, meta.id) };
}

const metaOf = (deps: ReadDeps, ownerId: string, id: string): ClientMeta | undefined => listClients(deps.db, ownerId).find((c) => c.id === id);
const notFound = () => apiError(404, "NOT_FOUND");

export const handleListClients = (request: Request, deps: ReadDeps) => requireOwner(request, deps, (p) =>
  json(200, {
    clients: listClients(deps.db, p.userId).map((c) => item(deps, p.userId, c)),
    owner_key_last4: getSettings(deps.db, p.userId).anthropicKeyLast4 ?? null,
  }));

function parseName(v: unknown): string | null {
  const name = typeof v === "string" ? v.trim() : "";
  return name && name.length <= NAME_MAX ? name : null;
}

/** The note as stored: trimmed, blank = none; `undefined` is a value that is not a valid note. */
function parseNote(v: unknown): string | null | undefined {
  if (v === null || v === undefined) return null;
  if (typeof v !== "string") return undefined;
  const note = v.trim();
  return note.length > NOTE_MAX ? undefined : note || null;
}

export const handleCreateClient = (request: Request, deps: ReadDeps) => requireOwner(request, deps, async (p) => {
  const body = await readJson<{ name?: unknown; note?: unknown }>(request);
  const name = parseName(body?.name);
  if (!name) return apiError(400, "INVALID_NAME", `name must be 1–${NAME_MAX} characters`);
  const note = parseNote(body?.note);
  if (note === undefined) return apiError(400, "INVALID_NOTE", `note must be at most ${NOTE_MAX} characters`);
  return json(201, createClient(deps.db, p.userId, { name, note }, now(deps)));
});

export const handleGetClient = (request: Request, id: string, deps: ReadDeps) => requireOwner(request, deps, (p) => {
  const meta = metaOf(deps, p.userId, id);
  return meta ? json(200, { ...item(deps, p.userId, meta), keys: listApiKeys(deps.db, p.userId, id), owner_key_last4: getSettings(deps.db, p.userId).anthropicKeyLast4 ?? null }) : notFound();
});

export const handlePatchClient = (request: Request, id: string, deps: ReadDeps) => requireOwner(request, deps, async (p) => {
  const body = await readJson<{ name?: unknown; note?: unknown }>(request);
  const patch: { name?: string; note?: string | null } = {};
  if (body?.name !== undefined) {
    const name = parseName(body.name);
    if (!name) return apiError(400, "INVALID_NAME", `name must be 1–${NAME_MAX} characters`);
    patch.name = name;
  }
  if (body?.note !== undefined) {
    const note = parseNote(body.note);
    if (note === undefined) return apiError(400, "INVALID_NOTE", `note must be at most ${NOTE_MAX} characters`);
    patch.note = note;
  }
  if (!("name" in patch) && !("note" in patch)) return apiError(400, "INVALID_BODY", "send a name or a note");
  const meta = updateClient(deps.db, p.userId, id, patch, now(deps));
  return meta ? json(200, item(deps, p.userId, meta)) : notFound();
});

export const handleDeleteClient = (request: Request, id: string, deps: ReadDeps) => requireOwner(request, deps, (p) =>
  deleteClient(deps.db, p.userId, id, now(deps)) ? new Response(null, { status: 204 }) : notFound());

export const handleClientAnthropicKeyPut = (request: Request, id: string, deps: ClientsDeps) => requireOwner(request, deps, async (p) => {
  if (!getClient(deps.db, p.userId, id)) return notFound();
  const body = await readJson<{ key?: unknown }>(request);
  const key = typeof body?.key === "string" ? body.key.trim() : "";
  if (!key) return apiError(400, "INVALID_BODY", "key required");
  const verdict = await verifyAnthropicKey(key, deps.fetchImpl);
  if (verdict === "invalid") return apiError(400, "ANTHROPIC_KEY_INVALID", "Anthropic rejected this key");
  if (verdict === "unreachable") return apiError(502, "ANTHROPIC_UNREACHABLE", "Could not reach the Anthropic API to verify the key");
  if (!setClientKey(deps.db, p.userId, id, encrypt(key, deps.masterKey), key.slice(-4), now(deps))) return notFound();
  return json(200, item(deps, p.userId, metaOf(deps, p.userId, id)!));
});

export const handleClientAnthropicKeyDelete = (request: Request, id: string, deps: ReadDeps) => requireOwner(request, deps, (p) =>
  clearClientKey(deps.db, p.userId, id, now(deps)) ? json(200, item(deps, p.userId, metaOf(deps, p.userId, id)!)) : notFound());

export const handleClientKeyCreate = (request: Request, id: string, deps: ReadDeps) => requireOwner(request, deps, async (p) => {
  if (!getClient(deps.db, p.userId, id)) return notFound();
  const body = await readJson<{ name?: unknown }>(request);
  const name = parseName(body?.name);
  if (!name) return apiError(400, "INVALID_NAME", `name must be 1–${NAME_MAX} characters`);
  if (activeKeyCount(deps.db, p.userId, id) >= MAX_ACTIVE_KEYS) return apiError(409, "KEY_LIMIT", `at most ${MAX_ACTIVE_KEYS} active keys`);
  return json(201, createApiKey(deps.db, p.userId, name, now(deps), id));
});

export const handleClientKeyRevoke = (request: Request, id: string, keyId: string, deps: ReadDeps) => requireOwner(request, deps, (p) =>
  getClient(deps.db, p.userId, id) && revokeApiKey(deps.db, p.userId, keyId, now(deps), id) ? new Response(null, { status: 204 }) : notFound());
