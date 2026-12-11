import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CURRENCY_FLAGS, flagClass } from "@/lib/rates/flags";

describe("currency flags", () => {
  it("names a flag-icons file for every mapped currency", () => {
    const missing = Object.entries(CURRENCY_FLAGS).filter(([, cc]) => !existsSync(path.join("node_modules/flag-icons/flags/4x3", `${cc}.svg`)));
    expect(missing).toEqual([]);
  });
  it("gives the euro the EU flag, and crypto, metals and multi-country units none", () => {
    expect(flagClass("EUR")).toBe("fi fi-eu");
    expect(flagClass("USD")).toBe("fi fi-us");
    for (const code of ["BTC", "XAU", "XDR", "XAF", "XOF", "XCD", "toString"]) expect(flagClass(code)).toBeNull();
  });
});
