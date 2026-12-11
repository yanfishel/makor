import type { ApiKeyMeta, OwnerKeyMeta } from "@/lib/api-keys";
import { PAGE_SIZE, clampPage, parsePage } from "@/lib/paging";

/** A key as the keys page lists it: an owner's carry their client; a user's are their own. */
export type ListedKey = ApiKeyMeta & Partial<Pick<OwnerKeyMeta, "clientId" | "clientName" | "clientDeleted">>;
/** Who a new key is for: not chosen yet (""), yourself, or a client's id. */
export type KeyTarget = "" | "self" | string;

export const KEY_STATUSES = ["active", "revoked", "all"] as const;
export type KeyStatus = (typeof KEY_STATUSES)[number];
/** The list's state, kept in the address: client ("" all, "own", or a client's id), status (active by default — a
 * revoked key is history, not something to act on) and the page. */
export interface KeysQuery { client: string; status: KeyStatus; page: number }

export const parseKeysQuery = (params: URLSearchParams): KeysQuery => {
  const status = params.get("status") ?? "";
  return { client: params.get("client") ?? "", status: (KEY_STATUSES as readonly string[]).includes(status) ? (status as KeyStatus) : "active", page: parsePage(params.get("page")) };
};

/** The address for a list state: only what differs from the default (all clients, active, page 1). */
export function keysUrl(path: string, q: KeysQuery): string {
  const params = new URLSearchParams();
  if (q.client) params.set("client", q.client);
  if (q.status !== "active") params.set("status", q.status);
  if (q.page > 1) params.set("page", String(q.page));
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

/** The list's filters: a client ("" all, "own" the account's own keys, or one client's id) and a status. */
export function filterKeys<K extends ListedKey>(keys: K[], f: Pick<KeysQuery, "client" | "status">): K[] {
  const byClient = !f.client ? keys : f.client === "own" ? keys.filter((k) => !k.clientId) : keys.filter((k) => k.clientId === f.client);
  return f.status === "all" ? byClient : byClient.filter((k) => (f.status === "revoked" ? k.revokedAt : !k.revokedAt));
}

/** One page of the (filtered) list, never past the last — a stale page after revocations still shows rows. */
export const keysPage = <K>(keys: K[], page: number): K[] => {
  const p = clampPage(page, keys.length);
  return keys.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE);
};

/** The create dialog opens on what the filter shows: a live client, yourself for own keys — else nothing, so an
 * owner always chooses. */
export const targetForFilter = (filter: string, clients: { id: string }[]): KeyTarget =>
  filter === "own" ? "self" : clients.some((c) => c.id === filter) ? filter : "";

/** Create needs a name — and from an owner an explicit choice of who uses the key: a key of their own reads their
 * documents and settings, and must never reach a client by default. */
export const canCreateKey = (name: string, target: KeyTarget, owner: boolean): boolean => name.trim() !== "" && (!owner || target !== "");

/** A key is revoked through its own scope's route: the account's (`/api/keys`) or its client's. */
export const keyRevokeUrl = (k: ListedKey): string => (k.clientId ? `/api/clients/${k.clientId}/keys/${k.id}` : `/api/keys/${k.id}`);

/** A create failure's message key: the key limit is worded for whoever the key was for (yours, or the client's). */
export function keyErrorKey(code: string | undefined, target: KeyTarget): string | null {
  if (code === "KEY_LIMIT") return target && target !== "self" ? "clients.errors.KEY_LIMIT" : "keys.errors.KEY_LIMIT";
  return code === "INVALID_NAME" ? "keys.errors.INVALID_NAME" : null;
}

/** Where a new key is created: the account's route, or the chosen client's. */
export const keyCreateUrl = (target: KeyTarget): string => (target && target !== "self" ? `/api/clients/${target}/keys` : "/api/keys");
