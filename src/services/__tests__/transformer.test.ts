import { describe, it, expect } from "vitest";
import { transformCode } from "../transformer";

const TWO_SUM = `
function twoSum(nums, target) {
  let left = 0;
  let right = nums.length - 1;
  while (left < right) {
    const sum = nums[left] + nums[right];
    if (sum === target) return [left, right];
    else if (sum < target) left++;
    else right--;
  }
  return [];
}
const nums = [2, 7, 11, 15];
twoSum(nums, 9);
`;

describe("transformCode", () => {
  it("transforms twoSum without stack overflow", () => {
    expect(() => transformCode(TWO_SUM)).not.toThrow();
  });

  it("succeeds and produces capturePoints", () => {
    const result = transformCode(TWO_SUM);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.capturePoints.length).toBeGreaterThan(0);
  });

  it("injects __enterLoop and __exitLoop", () => {
    const result = transformCode(TWO_SUM);
    if (!result.success) return;
    expect(result.transformedCode).toContain("__enterLoop");
    expect(result.transformedCode).toContain("__exitLoop");
  });

  it("produces multiple __capture calls", () => {
    const result = transformCode(TWO_SUM);
    if (!result.success) return;
    const captureCount = (result.transformedCode.match(/__capture\(/g) ?? []).length;
    expect(captureCount).toBeGreaterThan(3);
  });

  it("transformed code executes in a sandboxed Function() and tracks vars", () => {
    const result = transformCode(TWO_SUM);
    if (!result.success) return;
    const snapshots: number[] = [];
    const varStore = new Map<string, unknown>();
    const sandbox = new Function(
      "console", "__capture", "__trackVar",
      "__enterScope", "__exitScope", "__enterLoop", "__exitLoop",
      result.transformedCode,
    );
    expect(() =>
      sandbox(
        { log: () => {}, warn: () => {}, error: () => {} },
        (step: number) => { snapshots.push(step); },
        (name: string, val: unknown) => { varStore.set(name, val); },
        () => {}, () => {}, () => {}, () => {},
      )
    ).not.toThrow();
    expect(snapshots.length).toBeGreaterThan(0);
    expect(varStore.has("left")).toBe(true);
    expect(varStore.has("right")).toBe(true);
  });

  it("handles a for-loop without stack overflow", () => {
    const result = transformCode("for (let i = 0; i < 3; i++) { const x = i; }");
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.transformedCode).toContain("__enterLoop");
  });
});

// ─── Variable tracking inside functions, methods and loop headers ─────────────

const CONTAINS_DUPLICATE = `
class Solution {
  hasDuplicate(nums) {
    for (let i = 0; i < nums.length; i++) {
      for (let j = i + 1; j < nums.length; j++) {
        if (nums[i] === nums[j]) {
          return true;
        }
      }
    }
    return false;
  }
}
const result = new Solution().hasDuplicate([1, 2, 3, 1]);
`;

interface TrackedRun {
  /** Variable values and call stack recorded at each __capture call. */
  steps: { vars: Record<string, unknown>; stack: string[] }[];
}

function runTracked(code: string): TrackedRun {
  const result = transformCode(code);
  if (!result.success) throw new Error(result.error.message);
  const vars = new Map<string, unknown>();
  const stack: string[] = [];
  const steps: TrackedRun["steps"] = [];
  new Function(
    "__capture", "__trackVar", "__enterScope", "__exitScope", "__enterLoop", "__exitLoop",
    result.transformedCode,
  )(
    () => steps.push({ vars: Object.fromEntries(vars), stack: [...stack] }),
    (name: string, val: unknown) => vars.set(name, val),
    (fn: string) => stack.push(fn),
    () => stack.pop(),
    () => {},
    () => {},
  );
  return { steps };
}

describe("transformCode — variable tracking", () => {
  it("tracks function parameters on entry", () => {
    const { steps } = runTracked(CONTAINS_DUPLICATE);
    expect(steps[0].vars.nums).toEqual([1, 2, 3, 1]);
  });

  it("tracks for-loop variables on every iteration", () => {
    const { steps } = runTracked(CONTAINS_DUPLICATE);
    const pairs = steps
      .filter((s) => s.vars.j !== undefined)
      .map((s) => [s.vars.i, s.vars.j]);
    expect(pairs).toContainEqual([0, 1]);
    expect(pairs).toContainEqual([0, 2]);
    expect(pairs).toContainEqual([0, 3]);
  });

  it("tracks for-loop variables declared outside the header", () => {
    const { steps } = runTracked("let k; for (k = 0; k < 2; k++) { }");
    expect(steps.map((s) => s.vars.k)).toEqual(expect.arrayContaining([0, 1]));
  });

  it("tracks the binding of for...of loops", () => {
    const { steps } = runTracked("for (const x of [5, 6]) { }");
    expect(steps.map((s) => s.vars.x)).toEqual(expect.arrayContaining([5, 6]));
  });

  it("enters a call-stack frame for class methods", () => {
    const { steps } = runTracked(CONTAINS_DUPLICATE);
    expect(steps[0].stack).toEqual(["hasDuplicate"]);
  });

  it("captures a return before popping its frame", () => {
    const { steps } = runTracked("function f() { return 1; }\nf();");
    expect(steps.some((s) => s.stack.includes("f"))).toBe(true);
  });

  it("tracks rest and default parameters", () => {
    const { steps } = runTracked("function f(a = 1, ...rest) { return a; }\nf(undefined, 2, 3);");
    expect(steps[0].vars).toMatchObject({ a: 1, rest: [2, 3] });
  });
});
