/**
 * Runs every example through the real pipeline (transformer → executor worker
 * → analyser) and checks it produces the visualisations its card promises.
 */
import { describe, expect, it, vi } from "vitest";
import { transformCode } from "../../services/transformer";
import { AlgorithmAnalyzer } from "../../analysis/analyzer/AlgorithmAnalyzer";
import type { VisualizationState } from "../../analysis";
import type { ExecutionSnapshot, WorkerResponse } from "../../types";
import {
  EXAMPLES,
  EXAMPLE_CATEGORIES,
  examplesIn,
  searchExamples,
  type ExampleVisual,
} from "../catalog";

// A stand-in for the worker's global scope: the worker module assigns
// `self.onmessage` and calls `self.postMessage`.
const fakeSelf: {
  onmessage: ((e: { data: unknown }) => void) | null;
  postMessage: (msg: WorkerResponse) => void;
} = { onmessage: null, postMessage: () => {} };

// Loaded at collection time: the describe.each blocks below run examples
// while the suite is being collected.
vi.stubGlobal("self", fakeSelf);
await import("../../worker/executor.worker");

interface RunResult {
  snapshots: ExecutionSnapshot[];
  errors: string[];
  logs: unknown[][];
}

function run(code: string): RunResult {
  const transformed = transformCode(code);
  if (!transformed.success) throw new Error(transformed.error.message);
  const result: RunResult = { snapshots: [], errors: [], logs: [] };
  fakeSelf.postMessage = (msg) => {
    if (msg.type === "snapshot") result.snapshots.push(msg.snapshot);
    else if (msg.type === "error") result.errors.push(msg.message);
    else if (msg.type === "log") result.logs.push(msg.args);
  };
  fakeSelf.onmessage!({ data: { type: "execute", code: transformed.transformedCode } });
  return result;
}

const VISIBLE: Record<ExampleVisual, (s: VisualizationState) => boolean> = {
  array: (s) => s.arrays.length > 0,
  pointers: (s) => s.arrays.some((a) => a.pointers.length > 0),
  "hash map": (s) => s.hashMaps.length > 0,
  stack: (s) => s.stacks.some((st) => st.items.length > 0),
  queue: (s) => s.queues.some((q) => q.items.length > 0),
  "linked list": (s) => s.linkedLists.some((l) => l.nodes.length > 1),
  tree: (s) => s.binaryTrees.length > 0,
  graph: (s) => s.graphs.some((g) => g.edges.length > 0),
};

const analyzer = new AlgorithmAnalyzer();

describe("example catalog", () => {
  it("has unique ids and a known category for every example", () => {
    const ids = EXAMPLES.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of EXAMPLES) expect(EXAMPLE_CATEGORIES).toContain(e.category);
  });

  it("puts at least two examples in every category", () => {
    for (const c of EXAMPLE_CATEGORIES) expect(examplesIn(c).length).toBeGreaterThanOrEqual(2);
  });

  it("searches title, description, category and visuals", () => {
    expect(searchExamples("").length).toBe(EXAMPLES.length);
    expect(searchExamples("QUICK").map((e) => e.id)).toEqual(["quick-sort"]);
    expect(searchExamples("linked list").every((e) => e.shows.includes("linked list"))).toBe(true);
    expect(searchExamples("zzz-no-match")).toEqual([]);
  });

  describe.each(EXAMPLES.map((e) => [e.id, e] as const))("%s", (_id, example) => {
    const result = run(example.code);

    it("runs without errors, logs its answer, and stays a reasonable length", () => {
      expect(result.errors).toEqual([]);
      expect(result.logs.length).toBeGreaterThan(0);
      expect(result.snapshots.length).toBeGreaterThan(5);
      expect(result.snapshots.length).toBeLessThan(400);
    });

    it(`shows ${example.shows.join(", ")}`, () => {
      const states = result.snapshots.map((s) => analyzer.analyze(s));
      for (const visual of example.shows) {
        expect(states.some(VISIBLE[visual]), visual).toBe(true);
      }
    });
  });

  it("gives the right answers", () => {
    const answer = (id: string) => {
      const e = EXAMPLES.find((x) => x.id === id)!;
      return JSON.stringify(run(e.code).logs.at(-1));
    };
    expect(answer("bubble-sort")).toBe("[[1,2,3,5,8,9]]");
    expect(answer("selection-sort")).toBe("[[10,13,14,29,37]]");
    expect(answer("insertion-sort")).toBe("[[5,6,11,12,13]]");
    expect(answer("quick-sort")).toBe("[[1,5,7,8,9,10]]");
    expect(answer("merge-sort")).toBe("[[3,9,27,38,43,82]]");
    expect(answer("binary-search")).toBe('["found at index",6]');
    expect(answer("two-pointers")).toBe("[[3,4]]");
    expect(answer("sliding-window")).toBe('["best sum:",12]');
    expect(answer("two-sum")).toBe("[[2,5]]");
    expect(answer("first-unique")).toBe('["first unique at index",1]');
    expect(answer("valid-parentheses")).toBe('["valid?",true]');
    expect(answer("next-greater")).toBe("[[5,10,10,-1,-1]]");
    expect(answer("reverse-list")).toBe('["new head:",4]');
    expect(answer("detect-cycle")).toBe('["has cycle?",true]');
    expect(answer("bst-inorder")).toBe("[[1,3,4,6,8,10,14]]");
    expect(answer("tree-depth")).toBe('["depth:",4]');
    expect(answer("bfs")).toBe('["A -> B -> C -> D -> E -> F"]');
    expect(answer("dfs")).toBe('["A -> B -> D -> E -> F -> C"]');
    expect(answer("topological-sort")).toBe('["shop -> wash -> cook -> eat -> clean"]');
    expect(answer("climbing-stairs")).toBe('["ways:",21]');
    expect(answer("kadane")).toBe('["largest sum:",6]');
    expect(answer("coin-change")).toBe('["fewest coins:",2]');
  });
});
