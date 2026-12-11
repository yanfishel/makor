import { describe, expect, it } from "vitest";
import { barWidths, capRows, OTHERS_KEY } from "@/components/BarList";

describe("barWidths", () => {
  it("scales to the largest row and never divides by zero", () => {
    expect(barWidths([{ key: "a", n: 4 }, { key: "b", n: 1 }])).toEqual([100, 25]);
    expect(barWidths([])).toEqual([]);
    expect(barWidths([{ key: "a", n: 0 }])).toEqual([0]);
  });
});

describe("capRows", () => {
  const rows = (ns: number[]) => ns.map((n, i) => ({ key: `k${i}`, n }));
  it("keeps a short list as it is", () => {
    expect(capRows(rows([5, 3, 1]), 3)).toEqual(rows([5, 3, 1]));
  });
  it("folds everything past the limit into one 'others' row, so the list keeps its length", () => {
    expect(capRows(rows([9, 5, 3, 2, 1]), 3)).toEqual([{ key: "k0", n: 9 }, { key: "k1", n: 5 }, { key: OTHERS_KEY, n: 6 }]);
  });
});
