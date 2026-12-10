import type { KeyChoice } from "@/lib/mode";

export type ModeSummary = { kind: "local" } | { kind: "byok" } | { kind: "unlimited" } | { kind: "keyRequired" } | { kind: "trial"; left: number; total: number };

/** What `chooseKey` decided, reduced to what the UI shows. A spent trial is a trial with nothing left. */
export function modeSummary(i: { choice: KeyChoice; trialDocs: number; trialUsed: number }): ModeSummary {
  const { choice } = i;
  if (!choice.ok) {
    return choice.refuse === "ANTHROPIC_KEY_REQUIRED" ? { kind: "keyRequired" } : { kind: "trial", left: 0, total: i.trialDocs };
  }
  switch (choice.keySource) {
    case "local": return { kind: "local" };
    case "owner": case "client": return { kind: "byok" };
    case "server": return { kind: "unlimited" };
    case "trial": return { kind: "trial", left: Math.max(i.trialDocs - i.trialUsed, 0), total: i.trialDocs };
  }
}
