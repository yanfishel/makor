import { describe, expect, it } from "vitest";
import { engineChipClass, payerChipClass, sourceChipClass } from "@/lib/chip-tone";

describe("engine and source chips", () => {
  it("give ollama and anthropic, web and api their own token colours, unknown values the neutral ones", () => {
    expect(engineChipClass("ollama")).toContain("text-engine-ollama");
    expect(engineChipClass("anthropic")).toContain("text-engine-anthropic");
    expect(engineChipClass("ollama")).not.toBe(engineChipClass("anthropic"));
    expect(sourceChipClass("ui")).toContain("text-source-ui");
    expect(sourceChipClass("api")).toContain("text-source-api");
    for (const c of [engineChipClass("other"), sourceChipClass("cli")]) expect(c).toContain("text-muted-foreground");
    for (const c of [engineChipClass("ollama"), sourceChipClass("api")]) expect(c).not.toMatch(/emerald|amber|red-|zinc|blue-|violet-/);
  });
});

describe("payer chips", () => {
  it("give server, owner and client their own token colours, none the destructive tone, an unknown payer the neutral chip", () => {
    expect(payerChipClass("server")).toContain("text-payer-server");
    expect(payerChipClass("owner")).toContain("text-payer-owner");
    expect(payerChipClass("client")).toContain("text-payer-client");
    expect(payerChipClass("none")).toContain("text-destructive");
    expect(payerChipClass("martian")).toContain("text-muted-foreground");
    expect(payerChipClass(null)).toContain("text-muted-foreground");
    expect(new Set(["server", "owner", "client", "none"].map(payerChipClass)).size).toBe(4);
    for (const p of ["server", "owner", "client", "none"]) expect(payerChipClass(p)).not.toMatch(/emerald|amber|red-|zinc|blue-|violet-/);
  });
});
