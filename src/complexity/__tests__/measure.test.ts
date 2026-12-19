import { describe, it, expect } from "vitest";
import { transformCode } from "../../services/transformer";
import { runMeasurement, inputSizes, type MeasureRequest } from "../measureCore";
import { fitComplexity } from "../fit";
import type { InputSpec } from "../inputs";

function measure(code: string, fnName: string, inputs: InputSpec[], limits?: MeasureRequest["limits"]) {
  const tx = transformCode(code);
  if (!tx.success) throw new Error(tx.error.message);
  return runMeasurement({ code: tx.transformedCode, fnName, inputs, limits: { totalMs: 20_000, ...limits } });
}

function bigO(code: string, fnName: string, inputs: InputSpec[], limits?: MeasureRequest["limits"]) {
  const out = measure(code, fnName, inputs, limits);
  if (!out.ok) throw new Error(out.message);
  return fitComplexity(out.points)!.best.model.id;
}

const arr: InputSpec = { kind: "array-random" };
const sorted: InputSpec = { kind: "array-sorted" };
const num: InputSpec = { kind: "number-random" };
const n: InputSpec = { kind: "number-n" };

const BUBBLE = `
function bubbleSort(arr) {
  for (let i = 0; i < arr.length; i++) {
    let swapped = false;
    for (let j = 0; j < arr.length - i - 1; j++) {
      if (arr[j] > arr[j + 1]) {
        const tmp = arr[j]; arr[j] = arr[j + 1]; arr[j + 1] = tmp;
        swapped = true;
      }
    }
    if (!swapped) break;
  }
  return arr;
}
bubbleSort([3, 1, 2]);
console.log("top level output is ignored");
`;

describe("runMeasurement end to end", () => {
  it("bubble sort: O(n²) on random input, O(n) on sorted input", () => {
    expect(bigO(BUBBLE, "bubbleSort", [arr])).toBe("n²");
    expect(bigO(BUBBLE, "bubbleSort", [sorted])).toBe("n");
  });

  it("linear sum is O(n)", () => {
    const code = `function sum(nums) { let s = 0; for (const x of nums) s += x; return s; }`;
    expect(bigO(code, "sum", [arr])).toBe("n");
  });

  it("two sum with a Map is O(n)", () => {
    const code = `function twoSum(nums, target) {
      const seen = new Map();
      for (let i = 0; i < nums.length; i++) {
        const need = target - nums[i];
        if (seen.has(need)) return [seen.get(need), i];
        seen.set(nums[i], i);
      }
      return [];
    }`;
    expect(bigO(code, "twoSum", [arr, { kind: "constant", constant: "-1" }])).toBe("n");
  });

  it("binary search is O(log n)", () => {
    const code = `function binarySearch(arr, target) {
      let lo = 0, hi = arr.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (arr[mid] === target) return mid;
        if (arr[mid] < target) lo = mid + 1; else hi = mid - 1;
      }
      return -1;
    }`;
    expect(bigO(code, "binarySearch", [sorted, { kind: "constant", constant: "-1" }])).toBe("log n");
  });

  it("merge sort is O(n log n)", () => {
    const code = `function mergeSort(arr) {
      if (arr.length <= 1) return arr;
      const mid = Math.floor(arr.length / 2);
      const left = mergeSort(arr.slice(0, mid));
      const right = mergeSort(arr.slice(mid));
      const out = [];
      let i = 0, j = 0;
      while (i < left.length && j < right.length) {
        if (left[i] <= right[j]) out.push(left[i++]); else out.push(right[j++]);
      }
      while (i < left.length) out.push(left[i++]);
      while (j < right.length) out.push(right[j++]);
      return out;
    }`;
    expect(bigO(code, "mergeSort", [arr])).toBe("n log n");
  });

  it("naive recursive fibonacci is O(2ⁿ)", () => {
    const code = `function fib(n) { if (n < 2) return n; return fib(n - 1) + fib(n - 2); }`;
    const out = measure(code, "fib", [n]);
    expect(out.ok && out.stop.type).toBe("step-limit");
    expect(bigO(code, "fib", [n])).toBe("2ⁿ");
  });

  it("triple nested loop is O(n³)", () => {
    const code = `function triples(n) {
      let c = 0;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) c++;
      return c;
    }`;
    expect(bigO(code, "triples", [n])).toBe("n³");
  });

  it("first element lookup is O(1)", () => {
    const code = `const first = (arr) => { const x = arr[0]; return x; };`;
    expect(bigO(code, "first", [arr])).toBe("1");
  });

  it("reports progress point by point", () => {
    const tx = transformCode(`function f(a) { return a.length; }`);
    if (!tx.success) throw new Error();
    const seen: number[] = [];
    const out = runMeasurement(
      { code: tx.transformedCode, fnName: "f", inputs: [arr], limits: { maxN: 50 } },
      { onPoint: (p) => seen.push(p.n) },
    );
    expect(out.ok && out.stop).toEqual({ type: "max-size", n: 36 });
    expect(seen).toEqual(inputSizes(50));
  });

  it("stops on an error and keeps earlier points", () => {
    const code = `function f(arr) { if (arr.length > 10) throw new Error("too big"); return 1; }`;
    const out = measure(code, "f", [arr]);
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.stop).toMatchObject({ type: "error", n: 11, message: "Error: too big" });
      expect(out.points.at(-1)!.n).toBe(10);
    }
  });

  it("stops an infinite loop with the step limit", () => {
    const code = `function spin(arr) { while (true) {} }`;
    const out = measure(code, "spin", [arr]);
    expect(out.ok && out.stop).toEqual({ type: "step-limit", n: 1 });
  });

  it("explains setup problems", () => {
    expect(measure(`const x = 1;`, "nope", [arr])).toMatchObject({ ok: false });
    expect(measure(`throw new Error("boom")`, "f", [arr])).toMatchObject({
      ok: false,
      message: expect.stringContaining("boom"),
    });
    expect(measure(`while (true) {}`, "f", [])).toMatchObject({
      ok: false,
      message: expect.stringContaining("top-level"),
    });
    expect(measure(`function f(x) {}`, "f", [{ kind: "constant", constant: "{oops" }])).toMatchObject({
      ok: false,
      message: expect.stringContaining("JSON"),
    });
  });

  it("gives the same steps for the same inputs", () => {
    const a = measure(BUBBLE, "bubbleSort", [arr], { maxN: 200 });
    const b = measure(BUBBLE, "bubbleSort", [arr], { maxN: 200 });
    expect(a.ok && a.points.map((p) => p.steps)).toEqual(b.ok && b.points.map((p) => p.steps));
  });

  it("uses a random number input without crashing", () => {
    const code = `function f(arr, k) { return arr.slice(0, k).length; }`;
    expect(measure(code, "f", [arr, num], { maxN: 100 }).ok).toBe(true);
  });
});
