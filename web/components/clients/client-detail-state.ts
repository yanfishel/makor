import type { ClientListItem } from "@/components/clients/ClientsPanel";
import type { ApiKeyMeta } from "@/lib/api-keys";
import { jsonBody } from "@/lib/client-api";

/** A client with its keys, as `GET /api/clients/:id` answers (minus `owner_key_last4`, held apart). */
export type Detail = ClientListItem & { keys: ApiKeyMeta[] };

/** The shape of `api` — injected so the actions run without a browser. */
export type Call = <T>(url: string, init?: RequestInit) => Promise<T>;

/**
 * Each mutation answers with what it changed, and the page applies that answer: it never refetches,
 * so a failed reload cannot replace the page (the key token is shown once and must survive) and
 * name/note the owner is still typing are not overwritten by a server copy.
 */

/** A client answer replaces the client's own fields; the keys stay as they are. */
export const applyItem = (d: Detail, item: ClientListItem): Detail => ({ ...item, keys: d.keys });

export const addKey = (d: Detail, key: ApiKeyMeta): Detail => ({ ...d, keys: [key, ...d.keys], activeKeys: d.activeKeys + 1 });

export function markRevoked(d: Detail, keyId: string, at: Date): Detail {
  const was = d.keys.find((k) => k.id === keyId);
  if (!was || was.revokedAt) return d;
  return { ...d, keys: d.keys.map((k) => (k.id === keyId ? { ...k, revokedAt: at.toISOString() } : k)), activeKeys: Math.max(0, d.activeKeys - 1) };
}

/** The edit dialog's Save: a name, and a change — compared trimmed, a blank note being no note (as the server stores it). */
export const canSaveEdit = (d: Pick<Detail, "name" | "note">, name: string, note: string): boolean =>
  name.trim() !== "" && (name.trim() !== d.name || (note.trim() || null) !== d.note);

export const saveAction = async (call: Call, id: string, d: Detail, name: string, note: string) =>
  applyItem(d, await call<ClientListItem>(`/api/clients/${id}`, jsonBody("PATCH", { name: name.trim(), note: note.trim() })));

export const setKeyAction = async (call: Call, id: string, d: Detail, key: string) =>
  applyItem(d, await call<ClientListItem>(`/api/clients/${id}/anthropic-key`, jsonBody("PUT", { key: key.trim() })));

export const removeKeyAction = async (call: Call, id: string, d: Detail) =>
  applyItem(d, await call<ClientListItem>(`/api/clients/${id}/anthropic-key`, { method: "DELETE" }));

export async function createKeyAction(call: Call, id: string, d: Detail, name: string): Promise<{ detail: Detail; token: string }> {
  const made = await call<{ token: string; key: ApiKeyMeta }>(`/api/clients/${id}/keys`, jsonBody("POST", { name }));
  return { detail: addKey(d, made.key), token: made.token };
}

export async function revokeKeyAction(call: Call, id: string, d: Detail, keyId: string, now: Date = new Date()): Promise<Detail> {
  await call(`/api/clients/${id}/keys/${keyId}`, { method: "DELETE" });
  return markRevoked(d, keyId, now);
}
