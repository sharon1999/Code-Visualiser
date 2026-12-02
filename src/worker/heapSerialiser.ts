/**
 * Heap serialiser for execution snapshots.
 *
 * Turns live runtime values into JSON-safe snapshot data: primitives inline,
 * reference types moved into a heap map under stable `@hN` ids.
 *
 * One serialiser is created per execution. Its id counter and its
 * object → id cache live and reset together: resetting the counter alone
 * (e.g. per snapshot) while keeping the cache hands a new object an id that
 * an earlier object already owns, so the two collide in the heap map.
 */

import type { HeapEntry } from "../types";

export interface HeapSerialiser {
  serialise(
    value: unknown,
    heapMap: Record<string, HeapEntry>,
    depth?: number,
  ): unknown;
}

export function createHeapSerialiser(): HeapSerialiser {
  let heapIdCounter = 0;
  /** Same object → same id for the whole execution (pointer stability). */
  const heapIdCache = new WeakMap<object, string>();

  /**
   * Returns a stable `@hN` id for a reference-type value.
   * Allocates a new id on first encounter.
   */
  function heapId(obj: object): string {
    const cached = heapIdCache.get(obj);
    if (cached) return cached;
    const id = `@h${++heapIdCounter}`;
    heapIdCache.set(obj, id);
    return id;
  }

  /**
   * Recursively serialises a value for snapshot storage.
   *
   * - Primitives are returned as-is.
   * - Reference types are added to `heapMap` under their heap id, and the id
   *   string (`"@h1"` etc.) is returned in their place.
   *
   * Circular / deeply-nested structures are guarded by `depth`.
   */
  function serialise(
    value: unknown,
    heapMap: Record<string, HeapEntry>,
    depth = 0,
  ): unknown {
    if (depth > 8) return "[deep]";

    // Primitives – inline directly
    if (
      value === null ||
      value === undefined ||
      typeof value === "number" ||
      typeof value === "boolean" ||
      typeof value === "string" ||
      typeof value === "bigint" ||
      typeof value === "symbol"
    ) {
      return typeof value === "bigint"
        ? `${value.toString()}n`
        : typeof value === "symbol"
          ? value.toString()
          : value;
    }

    if (typeof value === "function") {
      const id = heapId(value as object);
      if (!heapMap[id]) {
        let src = "[function]";
        try {
          src = Function.prototype.toString.call(value);
          if (src.length > 200) src = src.slice(0, 200) + "…";
        } catch {
          /* ignore */
        }
        heapMap[id] = { id, kind: "function", value: src };
      }
      return id;
    }

    if (Array.isArray(value)) {
      const id = heapId(value);
      if (!heapMap[id]) {
        // Reserve the entry before recursing to handle circular refs
        heapMap[id] = { id, kind: "array", value: [] };
        heapMap[id].value = value
          .slice(0, 100)
          .map((item) => serialise(item, heapMap, depth + 1));
      }
      return id;
    }

    if (value instanceof Map) {
      const id = heapId(value);
      if (!heapMap[id]) {
        heapMap[id] = { id, kind: "map", value: [] };
        const entries: unknown[] = [];
        let count = 0;
        for (const [k, v] of value) {
          if (count++ > 50) { entries.push("[…]"); break; }
          entries.push([
            serialise(k, heapMap, depth + 1),
            serialise(v, heapMap, depth + 1),
          ]);
        }
        heapMap[id].value = entries;
      }
      return id;
    }

    if (value instanceof Set) {
      const id = heapId(value);
      if (!heapMap[id]) {
        heapMap[id] = { id, kind: "set", value: [] };
        const items: unknown[] = [];
        let count = 0;
        for (const v of value) {
          if (count++ > 50) { items.push("[…]"); break; }
          items.push(serialise(v, heapMap, depth + 1));
        }
        heapMap[id].value = items;
      }
      return id;
    }

    if (typeof value === "object") {
      const id = heapId(value as object);
      if (!heapMap[id]) {
        heapMap[id] = { id, kind: "object", value: {} };
        const repr: Record<string, unknown> = {};
        let count = 0;
        for (const key of Object.keys(value as object)) {
          if (count++ > 50) { repr["[…]"] = "…"; break; }
          try {
            repr[key] = serialise(
              (value as Record<string, unknown>)[key],
              heapMap,
              depth + 1,
            );
          } catch {
            repr[key] = "[unreadable]";
          }
        }
        heapMap[id].value = repr;
      }
      return id;
    }

    return String(value);
  }
  return { serialise };
}
