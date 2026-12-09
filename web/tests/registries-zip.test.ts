import { describe, expect, it } from "vitest";
import { strFromU8, strToU8, zipSync } from "fflate";
import { unzipFirst } from "@/lib/registries/zip";

describe("unzipFirst", () => {
  it("returns the one file of an archive", () => {
    const { name, data } = unzipFirst(zipSync({ "F.TXT": strToU8("hello") }));
    expect(name).toBe("F.TXT");
    expect(strFromU8(data)).toBe("hello");
  });
});
