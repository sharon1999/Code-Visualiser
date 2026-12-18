import { describe, it, expect } from "vitest";
import {
  buildCodeIndex,
  computeInlineValues,
  describeType,
  formatValue,
  HOVER_FORMAT,
  linesInCurrentScope,
} from "../inlineValues";
import type { ExecutionSnapshot, HeapEntry, StackFrame } from "../../types";

function snap(
  variables: Record<string, unknown>,
  heap: Record<string, HeapEntry> = {},
  callStack: StackFrame[] = [],
  line = 1,
): ExecutionSnapshot {
  return {
    id: 1,
    line,
    variables,
    heap,
    callStack,
    console: [],
    timestamp: 0,
    executionContext: { currentFunction: "<global>", loopDepth: 0 },
  };
}

const arr = (id: string, value: unknown[]): HeapEntry => ({ id, kind: "array", value });
const obj = (id: string, value: Record<string, unknown>): HeapEntry => ({ id, kind: "object", value });

// ─── formatValue ──────────────────────────────────────────────────────────────

describe("formatValue", () => {
  it("formats primitives", () => {
    expect(formatValue(3, {})).toBe("3");
    expect(formatValue("hi", {})).toBe('"hi"');
    expect(formatValue(null, {})).toBe("null");
    expect(formatValue(undefined, {})).toBe("undefined");
    expect(formatValue(true, {})).toBe("true");
  });

  it("resolves arrays and truncates long ones", () => {
    const heap = { "@h1": arr("@h1", [1, 2, 3]), "@h2": arr("@h2", [1, 2, 3, 4, 5, 6, 7, 8]) };
    expect(formatValue("@h1", heap)).toBe("[1, 2, 3]");
    expect(formatValue("@h2", heap)).toBe("[1, 2, 3, 4, 5, 6, …]");
  });

  it("collapses nested values past maxDepth", () => {
    const heap = {
      "@h1": obj("@h1", { val: 1, next: "@h2" }),
      "@h2": obj("@h2", { val: 2, next: null }),
    };
    expect(formatValue("@h1", heap)).toBe("{val: 1, next: {…}}");
    expect(formatValue("@h1", heap, HOVER_FORMAT)).toBe("{val: 1, next: {val: 2, next: null}}");
  });

  it("formats Map, Set and functions", () => {
    const heap: Record<string, HeapEntry> = {
      "@h1": { id: "@h1", kind: "map", value: [[2, 0], [7, 1]] },
      "@h2": { id: "@h2", kind: "set", value: ["a"] },
      "@h3": { id: "@h3", kind: "function", value: "function insert(root, val) { … }" },
    };
    expect(formatValue("@h1", heap)).toBe("Map(2) {2 => 0, 7 => 1}");
    expect(formatValue("@h2", heap)).toBe('Set(1) {"a"}');
    expect(formatValue("@h3", heap)).toBe("ƒ insert()");
  });

  it("marks cycles instead of recursing forever", () => {
    const heap = { "@h1": obj("@h1", { self: "@h1" }) };
    expect(formatValue("@h1", heap, HOVER_FORMAT)).toBe("{self: <circular>}");
  });

  it("treats an @h string with no heap entry as a plain string", () => {
    expect(formatValue("@h9", {})).toBe('"@h9"');
  });

  it("caps the overall length", () => {
    const long = "x".repeat(100);
    const out = formatValue(long, {});
    expect(out.length).toBe(48);
    expect(out.endsWith("…")).toBe(true);
  });
});

describe("describeType", () => {
  it("names primitives and heap kinds", () => {
    const heap = { "@h1": arr("@h1", [1, 2]) };
    expect(describeType(1, heap)).toBe("number");
    expect(describeType(null, heap)).toBe("null");
    expect(describeType("@h1", heap)).toBe("array(2)");
  });
});

// ─── buildCodeIndex ───────────────────────────────────────────────────────────

const CODE = [
  "function sum(nums) {",          // 1
  "  let total = 0;",              // 2
  "  for (const n of nums) {",     // 3
  "    total += n;",               // 4
  "  }",                           // 5
  "  return total;",               // 6
  "}",                             // 7
  "const data = { val: 1 };",      // 8
  "const result = sum([1, 2]);",   // 9
  "console.log(data.val, result);", // 10
].join("\n");

describe("buildCodeIndex", () => {
  it("returns null for code that does not parse", () => {
    expect(buildCodeIndex("const = ;")).toBeNull();
  });

  it("records function ranges", () => {
    const index = buildCodeIndex(CODE)!;
    expect(index.functions).toEqual([{ startLine: 1, endLine: 7 }]);
    expect(index.lineCount).toBe(10);
  });

  it("records variable names per line but not property names", () => {
    const index = buildCodeIndex(CODE)!;
    expect(index.identifiers.get(4)).toEqual(["total", "n"]);
    expect(index.identifiers.get(8)).toEqual(["data"]); // not `val`
    expect(index.identifiers.get(10)).toEqual(["console", "data", "result"]); // not `log` / `val`
  });
});

// ─── linesInCurrentScope ──────────────────────────────────────────────────────

describe("linesInCurrentScope", () => {
  const index = buildCodeIndex(CODE)!;

  it("is top-level code when no function is running", () => {
    expect([...linesInCurrentScope(index, [])]).toEqual([8, 9, 10]);
    expect([...linesInCurrentScope(index, [{ functionName: "<global>", line: null }])]).toEqual([8, 9, 10]);
  });

  it("is the running function's lines when one is on the stack", () => {
    const lines = linesInCurrentScope(index, [{ functionName: "sum", line: 1 }]);
    expect([...lines]).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("excludes functions nested inside the running one", () => {
    const code = [
      "function outer() {",        // 1
      "  let a = 1;",              // 2
      "  function inner() {",      // 3
      "    let b = 2;",            // 4
      "  }",                       // 5
      "  inner();",                // 6
      "}",                         // 7
      "outer();",                  // 8
    ].join("\n");
    const idx = buildCodeIndex(code)!;
    expect([...linesInCurrentScope(idx, [{ functionName: "outer", line: 1 }])]).toEqual([1, 2, 6, 7]);
    expect([...linesInCurrentScope(idx, [
      { functionName: "outer", line: 1 },
      { functionName: "inner", line: 3 },
    ])]).toEqual([3, 4, 5]);
  });
});

// ─── computeInlineValues ──────────────────────────────────────────────────────

describe("computeInlineValues", () => {
  const index = buildCodeIndex(CODE)!;

  it("labels lines of the running function with current values", () => {
    const heap = { "@h1": arr("@h1", [1, 2]) };
    const s = snap({ nums: "@h1", total: 1, n: 1, data: "@h2" }, heap, [{ functionName: "sum", line: 1 }], 4);
    const out = computeInlineValues(index, s);
    expect(out).toEqual([
      { line: 1, parts: [{ name: "nums", text: "[1, 2]", changed: false }], truncated: false },
      { line: 2, parts: [{ name: "total", text: "1", changed: false }], truncated: false },
      { line: 3, parts: [{ name: "n", text: "1", changed: false }, { name: "nums", text: "[1, 2]", changed: false }], truncated: false },
      { line: 4, parts: [{ name: "total", text: "1", changed: false }, { name: "n", text: "1", changed: false }], truncated: false },
      { line: 6, parts: [{ name: "total", text: "1", changed: false }], truncated: false },
    ]);
  });

  it("skips names that are not tracked yet and function values", () => {
    const heap: Record<string, HeapEntry> = { "@h9": { id: "@h9", kind: "function", value: "function sum(nums) {}" } };
    const out = computeInlineValues(index, snap({ sum: "@h9", result: 3 }, heap));
    expect(out).toEqual([
      { line: 9, parts: [{ name: "result", text: "3", changed: false }], truncated: false },
      { line: 10, parts: [{ name: "result", text: "3", changed: false }], truncated: false },
    ]);
  });

  it("flags values that changed since the previous snapshot", () => {
    const stack = [{ functionName: "sum", line: 1 }];
    const prev = snap({ total: 1, n: 1 }, {}, stack);
    const cur = snap({ total: 3, n: 2, nums: 5 }, {}, stack);
    const line4 = computeInlineValues(index, cur, prev).find((l) => l.line === 4)!;
    expect(line4.parts).toEqual([
      { name: "total", text: "3", changed: true },
      { name: "n", text: "2", changed: true },
    ]);
    const line1 = computeInlineValues(index, cur, prev).find((l) => l.line === 1)!;
    expect(line1.parts[0].changed).toBe(true); // `nums` newly appeared
  });

  it("notices changes deeper than the inline label shows", () => {
    const prev = snap({ data: "@h1" }, { "@h1": obj("@h1", { a: "@h2" }), "@h2": obj("@h2", { b: 1 }) });
    const cur = snap({ data: "@h1" }, { "@h1": obj("@h1", { a: "@h2" }), "@h2": obj("@h2", { b: 2 }) });
    const line8 = computeInlineValues(index, cur, prev).find((l) => l.line === 8)!;
    expect(line8.parts[0]).toEqual({ name: "data", text: "{a: {…}}", changed: true });
  });
});

describe("computeInlineValues label length", () => {
  it("drops later names once a line's labels get too long", () => {
    const index = buildCodeIndex("const r = alpha + beta + gamma;")!;
    const s = snap({ r: 1, alpha: "x".repeat(20), beta: "y".repeat(20), gamma: 3 });
    const [line] = computeInlineValues(index, s, undefined, undefined, 40);
    expect(line.parts.map((p) => p.name)).toEqual(["r", "alpha"]);
    expect(line.truncated).toBe(true);
  });

  it("always keeps the first name even if it alone is long", () => {
    const index = buildCodeIndex("const r = 1;")!;
    const [line] = computeInlineValues(index, snap({ r: "z".repeat(40) }), undefined, undefined, 10);
    expect(line.parts).toHaveLength(1);
    expect(line.truncated).toBe(false);
  });

  it("accepts a per-line budget", () => {
    const index = buildCodeIndex("const a = b;\nconst c = b;")!;
    const s = snap({ a: 1, b: 2, c: 3 });
    const out = computeInlineValues(index, s, undefined, undefined, (line) => (line === 1 ? 5 : 100));
    expect(out[0]).toMatchObject({ line: 1, truncated: true });
    expect(out[0].parts.map((p) => p.name)).toEqual(["a"]);
    expect(out[1].parts.map((p) => p.name)).toEqual(["c", "b"]);
  });
});
