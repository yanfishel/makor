import { describe, expect, it } from "vitest";
import { chooseKey, decideMode, type KeyChoice, type KeyInput } from "@/lib/mode";

describe("decideMode", () => {
  it("none mode is always local, key or not", () => {
    expect(decideMode({ authMode: "none", hasByokKey: false, trialUsed: 99, trialDocs: 5 })).toBe("local");
    expect(decideMode({ authMode: "none", hasByokKey: true, trialUsed: 0, trialDocs: 5 })).toBe("local");
  });
  it("clerk mode with a key is byok regardless of trial", () => {
    expect(decideMode({ authMode: "clerk", hasByokKey: true, trialUsed: 5, trialDocs: 5 })).toBe("byok");
  });
  it("clerk mode without a key runs the trial until exhausted", () => {
    expect(decideMode({ authMode: "clerk", hasByokKey: false, trialUsed: 4, trialDocs: 5 })).toBe("trial");
    expect(decideMode({ authMode: "clerk", hasByokKey: false, trialUsed: 5, trialDocs: 5 })).toBe("exhausted");
    expect(decideMode({ authMode: "clerk", hasByokKey: false, trialUsed: 0, trialDocs: 0 })).toBe("exhausted");
  });
});

describe("decideMode — unlimited users", () => {
  it("an unlimited user without a key stays on trial past the cap", () => {
    expect(decideMode({ authMode: "clerk", hasByokKey: false, trialUsed: 99, trialDocs: 5, unlimited: true })).toBe("trial");
    expect(decideMode({ authMode: "clerk", hasByokKey: false, trialUsed: 0, trialDocs: 0, unlimited: true })).toBe("trial");
  });
  it("a key still wins over the exemption", () => {
    expect(decideMode({ authMode: "clerk", hasByokKey: true, trialUsed: 0, trialDocs: 5, unlimited: true })).toBe("byok");
  });
});

const base: KeyInput = {
  authMode: "clerk", role: "user", keyPolicy: null, ownerHasKey: false,
  viaClient: false, clientHasKey: false, trialUsed: 0, trialDocs: 10,
};
const SERVER: KeyChoice = { ok: true, mode: "trial", keySource: "server", send: null, reserveTrial: false };
const OWNER: KeyChoice = { ok: true, mode: "byok", keySource: "owner", send: "owner", reserveTrial: false };
const CLIENT: KeyChoice = { ok: true, mode: "byok", keySource: "client", send: "client", reserveTrial: false };
const TRIAL: KeyChoice = { ok: true, mode: "trial", keySource: "trial", send: null, reserveTrial: true };
const KEY_REQUIRED: KeyChoice = { ok: false, refuse: "ANTHROPIC_KEY_REQUIRED" };
const EXHAUSTED: KeyChoice = { ok: false, refuse: "TRIAL_EXHAUSTED" };

type Who = Pick<KeyInput, "role" | "keyPolicy">;
const WHO: Record<string, Who> = {
  admin: { role: "admin", keyPolicy: null },
  "manager-server": { role: "manager", keyPolicy: "server" },
  "manager-own": { role: "manager", keyPolicy: "own" },
  user: { role: "user", keyPolicy: null },
};
const VIA: [string, Pick<KeyInput, "viaClient" | "clientHasKey">][] = [
  ["direct", { viaClient: false, clientHasKey: false }],
  ["client without key", { viaClient: true, clientHasKey: false }],
  ["client with key", { viaClient: true, clientHasKey: true }],
];
const TRIALS: [string, number][] = [["left", 3], ["spent", 10]];

/** The expected choice, written out from the spec's order rather than re-derived from the code. */
function expected(who: string, ownerHasKey: boolean, via: string, trialSpent: boolean): KeyChoice {
  if (via === "client with key") return CLIENT;
  if (who === "admin" || who === "manager-server") return SERVER;
  if (who === "manager-own") return ownerHasKey ? OWNER : KEY_REQUIRED;
  if (ownerHasKey) return OWNER;
  return trialSpent ? EXHAUSTED : TRIAL;
}

describe("chooseKey — clerk mode, every combination", () => {
  const rows = Object.keys(WHO).flatMap((who) => [true, false].flatMap((ownerHasKey) =>
    VIA.flatMap(([via]) => TRIALS.map(([t]) => [who, ownerHasKey, via, t] as const))));
  it.each(rows)("%s, owner key %s, %s, trial %s", (who, ownerHasKey, via, t) => {
    const v = VIA.find(([n]) => n === via)![1];
    const used = TRIALS.find(([n]) => n === t)![1];
    const got = chooseKey({ ...base, ...WHO[who], ownerHasKey, ...v, trialUsed: used });
    expect(got).toEqual(expected(who, ownerHasKey, via, t === "spent"));
  });
  it("covers 48 combinations", () => expect(rows).toHaveLength(48));
});

describe("chooseKey — the rules that matter", () => {
  it("an admin with a key of their own is still paid by the server", () => {
    expect(chooseKey({ ...base, ...WHO.admin, ownerHasKey: true })).toEqual(SERVER);
  });
  it("a manager on their own key without one is refused even with trial left", () => {
    expect(chooseKey({ ...base, ...WHO["manager-own"], trialUsed: 0 })).toEqual(KEY_REQUIRED);
  });
  it("a server-key manager's client with a key of its own pays with it", () => {
    expect(chooseKey({ ...base, ...WHO["manager-server"], viaClient: true, clientHasKey: true })).toEqual(CLIENT);
  });
  it("an own-key manager's client without a key falls to the manager's key", () => {
    expect(chooseKey({ ...base, ...WHO["manager-own"], ownerHasKey: true, viaClient: true })).toEqual(OWNER);
  });
  it("a zero trial allowance is exhausted at once", () => {
    expect(chooseKey({ ...base, trialUsed: 0, trialDocs: 0 })).toEqual(EXHAUSTED);
  });
});

describe("chooseKey — none mode", () => {
  const none = { ...base, authMode: "none" as const };
  it("is local and sends nothing without a key", () => {
    expect(chooseKey(none)).toEqual({ ok: true, mode: "local", keySource: "local", send: null, reserveTrial: false });
  });
  it("sends the owner's key when there is one", () => {
    expect(chooseKey({ ...none, ownerHasKey: true })).toEqual({ ok: true, mode: "local", keySource: "local", send: "owner", reserveTrial: false });
  });
  it("sends the client's key before the owner's", () => {
    expect(chooseKey({ ...none, ownerHasKey: true, viaClient: true, clientHasKey: true }))
      .toEqual({ ok: true, mode: "local", keySource: "local", send: "client", reserveTrial: false });
  });
  it("ignores role, policy and a spent trial", () => {
    expect(chooseKey({ ...none, ...WHO["manager-own"], trialUsed: 99 })).toMatchObject({ ok: true, mode: "local" });
  });
});
