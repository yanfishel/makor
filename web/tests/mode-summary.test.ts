import { describe, expect, it } from "vitest";
import { modeSummary } from "@/lib/mode-summary";
import type { KeyChoice } from "@/lib/mode";

const ok = (mode: "local" | "byok" | "trial", keySource: "local" | "owner" | "client" | "server" | "trial"): KeyChoice =>
  ({ ok: true, mode, keySource, send: null, reserveTrial: false });
const base = { trialDocs: 5, trialUsed: 2 };

describe("modeSummary", () => {
  it("local mode", () => {
    expect(modeSummary({ ...base, choice: ok("local", "local") })).toEqual({ kind: "local" });
  });
  it("the owner's or a client's own key is byok", () => {
    expect(modeSummary({ ...base, choice: ok("byok", "owner") })).toEqual({ kind: "byok" });
    expect(modeSummary({ ...base, choice: ok("byok", "client") })).toEqual({ kind: "byok" });
  });
  it("the server's key is unlimited", () => {
    expect(modeSummary({ ...base, choice: ok("trial", "server") })).toEqual({ kind: "unlimited" });
  });
  it("trial reports what is left, never below zero", () => {
    expect(modeSummary({ ...base, choice: ok("trial", "trial") })).toEqual({ kind: "trial", left: 3, total: 5 });
    expect(modeSummary({ ...base, trialUsed: 9, choice: ok("trial", "trial") })).toEqual({ kind: "trial", left: 0, total: 5 });
  });
  it("a spent trial is a trial with nothing left", () => {
    expect(modeSummary({ ...base, trialUsed: 5, choice: { ok: false, refuse: "TRIAL_EXHAUSTED" } })).toEqual({ kind: "trial", left: 0, total: 5 });
  });
  it("a manager on their own key without one is keyRequired", () => {
    expect(modeSummary({ ...base, choice: { ok: false, refuse: "ANTHROPIC_KEY_REQUIRED" } })).toEqual({ kind: "keyRequired" });
  });
});
