import { describe, it, expect } from "vitest";
import { generateInput, guessInput, mulberry32 } from "../inputs";
import { defaultFunction, findMeasurableFunctions } from "../functions";

describe("generateInput", () => {
  const rng = () => mulberry32(42);
  it("makes arrays of length n in the requested order", () => {
    const sorted = generateInput({ kind: "array-sorted" }, 50, rng()) as number[];
    const reversed = generateInput({ kind: "array-reversed" }, 50, rng()) as number[];
    expect(sorted).toHaveLength(50);
    expect(sorted).toEqual([...sorted].sort((a, b) => a - b));
    expect(reversed).toEqual([...sorted].reverse());
  });
  it("makes numbers, strings and fixed values", () => {
    expect(generateInput({ kind: "number-n" }, 7, rng())).toBe(7);
    expect(generateInput({ kind: "number-random" }, 7, rng())).toBeLessThanOrEqual(7);
    expect(generateInput({ kind: "string-random" }, 5, rng())).toMatch(/^[a-z]{5}$/);
    expect(generateInput({ kind: "constant", constant: "[1, 2]" }, 9, rng())).toEqual([1, 2]);
  });
  it("is repeatable for the same seed", () => {
    expect(generateInput({ kind: "array-random" }, 20, rng())).toEqual(generateInput({ kind: "array-random" }, 20, rng()));
  });
});

describe("guessInput", () => {
  it.each([
    ["nums", 0, "array-random"],
    ["n", 0, "number-n"],
    ["s", 0, "string-random"],
    ["target", 1, "constant"],
    ["k", 1, "number-random"],
    ["whatever", 0, "array-random"],
    ["whatever", 1, "number-random"],
  ] as const)("%s (position %i) → %s", (name, i, kind) => {
    expect(guessInput(name, i).kind).toBe(kind);
  });
  it("defaults search targets to a value that isn't there", () => {
    expect(guessInput("target", 1)).toEqual({ kind: "constant", constant: "-1" });
  });
});

describe("findMeasurableFunctions", () => {
  const code = `
    function helper(a, b = 2) { return a + b; }
    const main = (arr, { deep }, ...rest) => helper(arr.length, 1);
    export function exported(x) { return x; }
    async function later() {}
    const notFn = 5;
    main([1, 2, 3]);
  `;
  it("lists top-level functions with their parameters", () => {
    expect(findMeasurableFunctions(code)).toEqual([
      { name: "helper", params: ["a", "b"], line: 2, calledAtTopLevel: false },
      { name: "main", params: ["arr", "arg2", "rest"], line: 3, calledAtTopLevel: true },
      { name: "exported", params: ["x"], line: 4, calledAtTopLevel: false },
    ]);
  });
  it("picks the function the program calls", () => {
    expect(defaultFunction(findMeasurableFunctions(code))?.name).toBe("main");
  });
  it("returns nothing for code that doesn't parse", () => {
    expect(findMeasurableFunctions("function (")).toEqual([]);
  });
});
