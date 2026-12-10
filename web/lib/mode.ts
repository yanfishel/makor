import type { AuthMode } from "@/lib/config";
import type { KeyPolicy, Role } from "@/lib/users";

export type Mode = "local" | "byok" | "trial";

/** Whose Anthropic key paid, stored on the document row when it is reserved. */
export type KeySource = "trial" | "server" | "owner" | "client" | "local";

export interface KeyInput {
  authMode: AuthMode;
  role: Role;
  keyPolicy: KeyPolicy | null;
  ownerHasKey: boolean;
  viaClient: boolean;
  clientHasKey: boolean;
  trialUsed: number;
  trialDocs: number;
}

export type KeyChoice =
  | { ok: true; mode: Mode; keySource: KeySource; send: "owner" | "client" | null; reserveTrial: boolean }
  | { ok: false; refuse: "TRIAL_EXHAUSTED" | "ANTHROPIC_KEY_REQUIRED" };

const paid = (mode: Mode, keySource: KeySource, send: "owner" | "client" | null = null, reserveTrial = false): KeyChoice =>
  ({ ok: true, mode, keySource, send, reserveTrial });

/**
 * The KeyInput of an owner's request: role and policy from its users row, a missing row counting as a plain user.
 * `viaClient` marks a client key's request and `clientHasKey` whether that client stores an Anthropic key.
 */
export function ownKeyInput(i: { authMode: AuthMode; user: { role: string; keyPolicy: string | null } | undefined; ownerHasKey: boolean; trialUsed: number; trialDocs: number; viaClient?: boolean; clientHasKey?: boolean }): KeyInput {
  return {
    authMode: i.authMode, role: (i.user?.role ?? "user") as Role, keyPolicy: (i.user?.keyPolicy ?? null) as KeyPolicy | null,
    ownerHasKey: i.ownerHasKey, viaClient: i.viaClient ?? false, clientHasKey: i.clientHasKey ?? false, trialUsed: i.trialUsed, trialDocs: i.trialDocs,
  };
}

/**
 * Which key pays for an extraction — the one place that decides (spec, "Which key pays").
 * `send` names the stored key to decrypt and forward; null means the engine uses the server's own.
 * A manager on their own key never falls back to the server's: the admin did not choose to pay.
 */
export function chooseKey(i: KeyInput): KeyChoice {
  const clientKey = i.viaClient && i.clientHasKey;
  if (i.authMode === "none") return paid("local", "local", clientKey ? "client" : i.ownerHasKey ? "owner" : null);
  if (clientKey) return paid("byok", "client", "client");
  if (i.role === "admin") return paid("trial", "server");
  if (i.role === "manager") {
    if (i.keyPolicy === "server") return paid("trial", "server");
    return i.ownerHasKey ? paid("byok", "owner", "owner") : { ok: false, refuse: "ANTHROPIC_KEY_REQUIRED" };
  }
  if (i.ownerHasKey) return paid("byok", "owner", "owner");
  return i.trialUsed < i.trialDocs ? paid("trial", "trial", null, true) : { ok: false, refuse: "TRIAL_EXHAUSTED" };
}
