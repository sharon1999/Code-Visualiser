import { describe, it, expect } from "vitest";
import { buildUserMessage, describeStep } from "../explainer.ts";

const CODE = "let a = 1;\nlet b = a + 1;";

describe("buildUserMessage", () => {
  it("asks about the line alone when there's no step", () => {
    expect(buildUserMessage({ code: CODE, line: 2 })).toBe(
      "<code>\n1: let a = 1;\n2: let b = a + 1;\n</code>\n\nExplain line 2.",
    );
  });

  it("adds the step's facts inside <step> tags", () => {
    const message = buildUserMessage({
      code: CODE,
      line: 2,
      step: { callStack: ["<global>"], before: { a: "1" }, after: { a: "1", b: "2" }, console: [] },
    });
    expect(message).toMatch(/^<code>\n1: let a = 1;\n2: let b = a \+ 1;\n<\/code>\n\n<step>\n/);
    expect(message).toMatch(/\n<\/step>\n\nExplain this step\.$/);
  });
});

describe("describeStep", () => {
  it("lists what changed, what didn't, and what was printed", () => {
    const text = describeStep(5, {
      callStack: ["<global>", "bubbleSort", "swap"],
      before: { i: "0", arr: "[3, 1]", tmp: "3" },
      after: { i: "0", arr: "[1, 3]", n: "2" },
      console: ["swapped"],
    });
    expect(text).toBe(
      [
        "Line 5 just ran.",
        "Call stack: bubbleSort → swap (the last one is running).",
        "Changed:",
        "  arr: [3, 1] → [1, 3]",
        "  n = 2 (new)",
        "  tmp is no longer in scope",
        "Unchanged: i = 0",
        "Printed:",
        "  swapped",
      ].join("\n"),
    );
  });

  it("says when it's the first step and no function is running", () => {
    const text = describeStep(1, { callStack: ["<global>"], before: null, after: { a: "1" }, console: [] });
    expect(text).toBe(
      [
        "Line 1 just ran.",
        "Call stack: top-level code, no function is running.",
        "This is the first step of the program.",
        "Changed:",
        "  a = 1 (new)",
      ].join("\n"),
    );
  });

  it("says when nothing changed", () => {
    const text = describeStep(3, { callStack: [], before: { a: "1" }, after: { a: "1" }, console: [] });
    expect(text).toContain("Changed: nothing.");
  });
});
