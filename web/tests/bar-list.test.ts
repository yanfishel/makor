import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BarList, barWidths, capRows, OTHERS_KEY } from "@/components/BarList";

describe("barWidths", () => {
  it("scales to the largest row and never divides by zero", () => {
    expect(barWidths([{ key: "a", n: 4 }, { key: "b", n: 1 }])).toEqual([100, 25]);
    expect(barWidths([])).toEqual([]);
    expect(barWidths([{ key: "a", n: 0 }])).toEqual([0]);
  });
});

describe("capRows", () => {
  const rows = (ns: number[]) => ns.map((n, i) => ({ key: `k${i}`, n }));
  it("keeps a list that fits, and one a single row over (an 'others' of one would hide a name for nothing)", () => {
    expect(capRows(rows([5, 3, 1]), 3)).toEqual(rows([5, 3, 1]));
    expect(capRows(rows([5, 3, 2, 1]), 3)).toEqual(rows([5, 3, 2, 1]));
  });
  it("keeps the first `keep` rows and folds the rest into one 'others' row after them", () => {
    expect(capRows(rows([9, 5, 3, 2, 1]), 2)).toEqual([{ key: "k0", n: 9 }, { key: "k1", n: 5 }, { key: OTHERS_KEY, n: 6 }]);
  });
});

describe("BarList labels", () => {
  it("set a label in its own direction, so a Latin name reads right on a Hebrew page", () => {
    const html = renderToStaticMarkup(createElement(BarList, { rows: [{ key: "c1", n: 2 }], label: () => "Acme Ltd" }));
    expect(html).toMatch(/<span[^>]*dir="auto"[^>]*>Acme Ltd<\/span>/);
  });
});
