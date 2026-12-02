import { describe, it, expect } from "vitest";
import { createHeapSerialiser } from "../heapSerialiser";
import type { HeapEntry } from "../../types";

/** Serialises `vars` into a fresh snapshot heap, as buildSnapshot does. */
function snapshot(
  heap: ReturnType<typeof createHeapSerialiser>,
  vars: Record<string, unknown>,
) {
  const heapMap: Record<string, HeapEntry> = {};
  const variables: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(vars)) variables[k] = heap.serialise(v, heapMap);
  return { variables, heapMap };
}

describe("createHeapSerialiser", () => {
  it("inlines primitives", () => {
    const heap = createHeapSerialiser();
    expect(snapshot(heap, { n: 1, s: "a", b: true, x: null }).variables).toEqual({
      n: 1, s: "a", b: true, x: null,
    });
  });

  it("keeps the same id for the same object across snapshots", () => {
    const heap = createHeapSerialiser();
    const arr = [1, 2];
    const first = snapshot(heap, { arr });
    const second = snapshot(heap, { arr });
    expect(second.variables.arr).toBe(first.variables.arr);
  });

  // Regression: the id counter used to reset per snapshot while the
  // object → id cache persisted, so a new array could be handed the id of an
  // earlier object and render as that object (e.g. `nums` showing as `sol`).
  it("never gives a new object an id already owned by an earlier object", () => {
    const heap = createHeapSerialiser();
    const sol = {};
    snapshot(heap, { sol });

    const nums = [3, 1, 4];
    const { variables, heapMap } = snapshot(heap, { sol, nums });

    expect(variables.nums).not.toBe(variables.sol);
    expect(heapMap[variables.nums as string]).toMatchObject({ kind: "array", value: [3, 1, 4] });
    expect(heapMap[variables.sol as string]).toMatchObject({ kind: "object" });
  });

  it("starts ids from @h1 for each new serialiser (one per execution)", () => {
    const a = snapshot(createHeapSerialiser(), { x: [] });
    const b = snapshot(createHeapSerialiser(), { y: {} });
    expect(a.variables.x).toBe("@h1");
    expect(b.variables.y).toBe("@h1");
  });
});
