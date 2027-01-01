import { describe, it, expect } from "vitest";
import { buildStepContext, STEP_CONTEXT_LIMITS } from "../stepContext";
import type { ExecutionSnapshot, HeapEntry } from "../../types";

function snap(fields: Partial<ExecutionSnapshot> = {}): ExecutionSnapshot {
  return {
    id: 1,
    line: 1,
    variables: {},
    heap: {},
    callStack: [{ functionName: "<global>", line: null }],
    console: [],
    timestamp: 0,
    executionContext: { currentFunction: "<global>", loopDepth: 0 },
    ...fields,
  };
}

const arr = (id: string, value: unknown[]): HeapEntry => ({ id, kind: "array", value });
const fn = (id: string, value: string): HeapEntry => ({ id, kind: "function", value });

describe("buildStepContext", () => {
  it("formats variables before and after as short text, resolving heap references", () => {
    const previous = snap({ variables: { i: 0, nums: "@h1" }, heap: { "@h1": arr("@h1", [3, 1]) } });
    const current = snap({ variables: { i: 1, nums: "@h1", name: "hi" }, heap: { "@h1": arr("@h1", [1, 3]) } });

    expect(buildStepContext(current, previous)).toEqual({
      callStack: ["<global>"],
      before: { i: "0", nums: "[3, 1]" },
      after: { i: "1", nums: "[1, 3]", name: '"hi"' },
      console: [],
    });
  });

  it("has no before at the first step", () => {
    expect(buildStepContext(snap({ variables: { a: 1 } }), undefined).before).toBeNull();
  });

  it("leaves out functions", () => {
    const current = snap({
      variables: { sort: "@h1", n: 2 },
      heap: { "@h1": fn("@h1", "function sort() {}") },
    });
    expect(buildStepContext(current, undefined).after).toEqual({ n: "2" });
  });

  it("keeps only what this step printed", () => {
    const previous = snap({ console: ["one"] });
    const current = snap({ console: ["one", "two", "three"] });
    expect(buildStepContext(current, previous).console).toEqual(["two", "three"]);
  });

  it("keeps the call stack's function names, outermost first", () => {
    const current = snap({
      callStack: [
        { functionName: "<global>", line: null },
        { functionName: "fib", line: 1 },
        { functionName: "fib", line: 3 },
      ],
    });
    expect(buildStepContext(current, undefined).callStack).toEqual(["<global>", "fib", "fib"]);
  });

  it("stays within the server's limits", () => {
    const variables = Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`v${i}`, "x".repeat(500)]));
    const current = snap({
      variables,
      console: Array.from({ length: 30 }, () => "y".repeat(500)),
      callStack: Array.from({ length: 80 }, () => ({ functionName: "f", line: 1 })),
    });
    const context = buildStepContext(current, undefined);

    expect(Object.keys(context.after)).toHaveLength(STEP_CONTEXT_LIMITS.variables);
    expect(Object.values(context.after).every((text) => text.length <= STEP_CONTEXT_LIMITS.valueChars)).toBe(true);
    expect(context.console).toHaveLength(STEP_CONTEXT_LIMITS.consoleLines);
    expect(context.console.every((line) => line.length <= STEP_CONTEXT_LIMITS.valueChars)).toBe(true);
    expect(context.callStack).toHaveLength(STEP_CONTEXT_LIMITS.frames);
  });
});
