import type { ClientListItem } from "@/components/clients/ClientsPanel";
import type { ApiKeyMeta } from "@/lib/api-keys";
import type { ClientMeta } from "@/lib/clients";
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

/** What the client dialog holds: name and note, a key typed to save (or replace the saved one), or the saved key marked to go. */
export interface ClientEdit { name: string; note: string; keyInput: string; removeKey: boolean }

const changedText = (d: Pick<ClientListItem, "name" | "note">, e: ClientEdit) => e.name.trim() !== d.name || (e.note.trim() || null) !== d.note;

/** The dialog's Save: a name, and a change — name and note compared trimmed (a blank note is no note, as the server
 * stores it), a key typed, or the saved key marked for removal. */
export const canSaveEdit = (d: Pick<ClientListItem, "name" | "note" | "keyLast4">, e: ClientEdit): boolean =>
  e.name.trim() !== "" && (changedText(d, e) || e.keyInput.trim() !== "" || (e.removeKey && d.keyLast4 !== null));

/**
 * One Save, in order: name and note when they changed, then the key — removed when marked (a typed key is then
 * ignored), else put when one was typed (the server verifies it with Anthropic). Each answer is the client as it now
 * stands, so a key step that fails still hands back the saved name, with the failure for the dialog to show.
 */
export async function applyClientEdit(call: Call, saved: ClientListItem, e: ClientEdit): Promise<{ item: ClientListItem; failure: unknown }> {
  let item = saved;
  try {
    if (changedText(saved, e)) item = await call<ClientListItem>(`/api/clients/${saved.id}`, jsonBody("PATCH", { name: e.name.trim(), note: e.note.trim() }));
    if (e.removeKey && saved.keyLast4) item = await call<ClientListItem>(`/api/clients/${saved.id}/anthropic-key`, { method: "DELETE" });
    else if (e.keyInput.trim()) item = await call<ClientListItem>(`/api/clients/${saved.id}/anthropic-key`, jsonBody("PUT", { key: e.keyInput.trim() }));
    return { item, failure: null };
  } catch (failure) { return { item, failure }; }
}

/**
 * Creates a client, then puts its key when one was typed. A rejected key does not undo the client: the answer carries
 * the client as it now stands (`item`), so the dialog can stay open on it, as an edit, with the failure — or no item
 * when the client cannot be read back, never a throw: the client exists, and a throw would invite a second create.
 * Any other failure — the create itself — is thrown.
 */
export async function createClientAction(call: Call, e: ClientEdit): Promise<{ id: string; failure: unknown; item: ClientListItem | null }> {
  const made = await call<ClientMeta>("/api/clients", jsonBody("POST", { name: e.name.trim(), ...(e.note.trim() ? { note: e.note.trim() } : {}) }));
  if (!e.keyInput.trim()) return { id: made.id, failure: null, item: null };
  try {
    await call(`/api/clients/${made.id}/anthropic-key`, jsonBody("PUT", { key: e.keyInput.trim() }));
    return { id: made.id, failure: null, item: null };
  } catch (failure) {
    try {
      const d = await call<Detail & { owner_key_last4: string | null }>(`/api/clients/${made.id}`);
      const item: ClientListItem = { id: d.id, name: d.name, note: d.note, keyLast4: d.keyLast4, createdAt: d.createdAt, updatedAt: d.updatedAt, deletedAt: d.deletedAt, payer: d.payer, activeKeys: d.activeKeys };
      return { id: made.id, failure, item };
    } catch { return { id: made.id, failure, item: null }; }
  }
}

/** Which client dialog is open: New client, or the edit of one listed client. */
export type ClientDialog = { mode: "create" } | { mode: "edit"; client: ClientListItem };

/**
 * What one Save comes to, for the clients page to apply: `saved` (close; `put` the client in the list when it changed),
 * `created` (go to the new client's page), `stay` (keep the dialog open on `dialog`, with what was typed and the
 * failure; `put` a client the save did change — a create whose key was rejected becomes the edit of the created client,
 * so a retry never creates a second one) or `createdKeyFailed` (the client exists but cannot be read back: close, reload
 * the list, say the key failed).
 */
export type SubmitOutcome =
  | { kind: "saved"; put: ClientListItem | null }
  | { kind: "created"; id: string }
  | { kind: "stay"; dialog: ClientDialog; put: ClientListItem | null; failure: unknown }
  | { kind: "createdKeyFailed"; id: string; failure: unknown };

export async function submitClientDialog(call: Call, dialog: ClientDialog, e: ClientEdit): Promise<SubmitOutcome> {
  if (dialog.mode === "edit") {
    const { item, failure } = await applyClientEdit(call, dialog.client, e);
    const put = item === dialog.client ? null : item;
    return failure ? { kind: "stay", dialog: { mode: "edit", client: item }, put, failure } : { kind: "saved", put };
  }
  try {
    const made = await createClientAction(call, e);
    if (!made.failure) return { kind: "created", id: made.id };
    return made.item ? { kind: "stay", dialog: { mode: "edit", client: made.item }, put: made.item, failure: made.failure } : { kind: "createdKeyFailed", id: made.id, failure: made.failure };
  } catch (failure) { return { kind: "stay", dialog, put: null, failure }; }
}

export async function createKeyAction(call: Call, id: string, d: Detail, name: string): Promise<{ detail: Detail; token: string }> {
  const made = await call<{ token: string; key: ApiKeyMeta }>(`/api/clients/${id}/keys`, jsonBody("POST", { name }));
  return { detail: addKey(d, made.key), token: made.token };
}

export async function revokeKeyAction(call: Call, id: string, d: Detail, keyId: string, now: Date = new Date()): Promise<Detail> {
  await call(`/api/clients/${id}/keys/${keyId}`, { method: "DELETE" });
  return markRevoked(d, keyId, now);
}
