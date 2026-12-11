import type { ApiKeyMeta, OwnerKeyMeta } from "@/lib/api-keys";

/** A key as the keys page lists it: an owner's carry their client; a user's are their own. */
export type ListedKey = ApiKeyMeta & Partial<Pick<OwnerKeyMeta, "clientId" | "clientName" | "clientDeleted">>;
/** Who a new key is for: not chosen yet (""), yourself, or a client's id. */
export type KeyTarget = "" | "self" | string;

/** The list's client filter: "" all, "own" the account's own keys, or one client's id. */
export const filterKeys = <K extends ListedKey>(keys: K[], filter: string): K[] =>
  !filter ? keys : filter === "own" ? keys.filter((k) => !k.clientId) : keys.filter((k) => k.clientId === filter);

/** The create dialog opens on what the filter shows: a live client, yourself for own keys — else nothing, so an
 * owner always chooses. */
export const targetForFilter = (filter: string, clients: { id: string }[]): KeyTarget =>
  filter === "own" ? "self" : clients.some((c) => c.id === filter) ? filter : "";

/** Create needs a name — and from an owner an explicit choice of who uses the key: a key of their own reads their
 * documents and settings, and must never reach a client by default. */
export const canCreateKey = (name: string, target: KeyTarget, owner: boolean): boolean => name.trim() !== "" && (!owner || target !== "");

/** A key is revoked through its own scope's route: the account's (`/api/keys`) or its client's. */
export const keyRevokeUrl = (k: ListedKey): string => (k.clientId ? `/api/clients/${k.clientId}/keys/${k.id}` : `/api/keys/${k.id}`);

/** Where a new key is created: the account's route, or the chosen client's. */
export const keyCreateUrl = (target: KeyTarget): string => (target && target !== "self" ? `/api/clients/${target}/keys` : "/api/keys");
