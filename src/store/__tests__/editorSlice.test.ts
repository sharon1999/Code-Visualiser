import { describe, it, expect } from "vitest";
import reducer, { setShowInlineValues } from "../editorSlice";

describe("editorSlice: inline values toggle", () => {
  it("is on by default", () => {
    expect(reducer(undefined, { type: "@@init" }).showInlineValues).toBe(true);
  });

  it("can be switched off and on again", () => {
    const off = reducer(undefined, setShowInlineValues(false));
    expect(off.showInlineValues).toBe(false);
    expect(reducer(off, setShowInlineValues(true)).showInlineValues).toBe(true);
  });
});
