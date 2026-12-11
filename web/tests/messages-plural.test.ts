import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";
import en from "@/messages/en.json";
import he from "@/messages/he.json";

describe("the documents counter", () => {
  it("agrees with its number in both languages", () => {
    const ten = createTranslator({ locale: "en", messages: en, namespace: "documents" });
    const thn = createTranslator({ locale: "he", messages: he, namespace: "documents" });
    expect(ten("count", { n: 1 })).toBe("1 document");
    expect(ten("count", { n: 2 })).toBe("2 documents");
    expect(thn("count", { n: 1 })).toBe("מסמך אחד");
    expect(thn("count", { n: 2 })).toBe("2 מסמכים");
  });
});
