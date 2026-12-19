import { describe, it, expect } from "vitest";
import { fitComplexity, growthOnDoubling, predict, type DataPoint } from "../fit";
import { inputSizes } from "../measureCore";

const sizes = (max: number) => inputSizes(max);
const make = (max: number, f: (n: number) => number): DataPoint[] =>
  sizes(max).map((n) => ({ n, steps: Math.round(f(n)) }));

describe("fitComplexity", () => {
  it.each([
    ["1", make(100_000, () => 7)],
    ["log n", make(100_000, (n) => 4 * Math.log2(n) + 3)],
    ["n", make(100_000, (n) => 5 * n + 20)],
    ["n log n", make(20_000, (n) => 2 * n * Math.log2(n) + n + 10)],
    ["n²", make(1_500, (n) => 3 * n * n + 5 * n + 10)],
    ["n³", make(150, (n) => n ** 3 + 2 * n * n)],
    ["2ⁿ", make(24, (n) => 1.6 * 2 ** n + 4)],
    ["2ⁿ", make(24, (n) => 3 * 1.618 ** n)],
  ] as const)("recognises O(%s)", (id, points) => {
    const fit = fitComplexity(points)!;
    expect(fit.best.model.id).toBe(id);
    expect(fit.best.score).toBeLessThan(0.05);
  });

  it("predicts close to the data for the best model", () => {
    const fit = fitComplexity(make(1_500, (n) => 3 * n * n))!;
    expect(predict(fit.best, 1000) / 3_000_000).toBeCloseTo(1, 2);
  });

  it("tolerates noise", () => {
    let seed = 1;
    const noise = () => 1 + ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.1;
    const fit = fitComplexity(make(1_500, (n) => n * n * noise()))!;
    expect(fit.best.model.id).toBe("n²");
  });

  it("needs a minimum number of points", () => {
    expect(fitComplexity(make(3, (n) => n))).toBeNull();
  });

  it("ignores 2ⁿ once inputs get large", () => {
    const fit = fitComplexity(make(1_000, (n) => n))!;
    expect(fit.ranked.some((f) => f.model.id === "2ⁿ")).toBe(false);
  });
});

describe("growthOnDoubling", () => {
  it("compares the last point with one about half its size", () => {
    const points = make(1_500, (n) => n * n);
    const g = growthOnDoubling(points)!;
    expect(g.toN).toBe(points.at(-1)!.n);
    expect(g.sizeFactor).toBeGreaterThan(1.5);
    expect(g.sizeFactor).toBeLessThan(2.6);
    expect(g.stepFactor).toBeCloseTo(g.sizeFactor ** 2, 1);
  });

  it("returns null without enough points", () => {
    expect(growthOnDoubling([{ n: 1, steps: 1 }])).toBeNull();
  });
});
