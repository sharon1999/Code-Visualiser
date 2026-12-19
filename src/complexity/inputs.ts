/**
 * Input generators for complexity measurement: each function parameter gets
 * an input kind, and every kind can produce a value of any size n.
 * Values come from a seeded random generator, so measuring twice gives the
 * same inputs and the same step counts.
 */

export type InputKind =
  | "array-random"
  | "array-sorted"
  | "array-reversed"
  | "number-n"
  | "number-random"
  | "string-random"
  | "constant";

export interface InputSpec {
  kind: InputKind;
  /** JSON text, used by the "constant" kind. */
  constant?: string;
}

export const INPUT_KINDS: readonly { kind: InputKind; label: string; hint: string }[] = [
  { kind: "array-random", label: "Array · random", hint: "n random integers" },
  { kind: "array-sorted", label: "Array · sorted", hint: "n integers, ascending" },
  { kind: "array-reversed", label: "Array · reversed", hint: "n integers, descending" },
  { kind: "number-n", label: "Number = n", hint: "the input size itself" },
  { kind: "number-random", label: "Number · random", hint: "a random integer from 0 to n" },
  { kind: "string-random", label: "String · random", hint: "n random lowercase letters" },
  { kind: "constant", label: "Fixed value", hint: "the same JSON value every run" },
];

/** mulberry32: small, fast, seedable PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedFor(n: number): number {
  return Math.imul(n + 1, 2654435761) >>> 0;
}

const randInt = (rng: () => number, max: number) => Math.floor(rng() * (max + 1));

function randomArray(n: number, rng: () => number): number[] {
  const max = Math.max(10, n * 10);
  return Array.from({ length: n }, () => randInt(rng, max));
}

/** Throws if a "constant" value isn't valid JSON. */
export function generateInput(spec: InputSpec, n: number, rng: () => number): unknown {
  switch (spec.kind) {
    case "array-random":
      return randomArray(n, rng);
    case "array-sorted":
      return randomArray(n, rng).sort((a, b) => a - b);
    case "array-reversed":
      return randomArray(n, rng).sort((a, b) => b - a);
    case "number-n":
      return n;
    case "number-random":
      return randInt(rng, n);
    case "string-random":
      return Array.from({ length: n }, () => String.fromCharCode(97 + randInt(rng, 25))).join("");
    case "constant":
      return JSON.parse(spec.constant?.trim() || "null");
  }
}

/**
 * A sensible default input from a parameter's name and position.  Something
 * being searched for (`target`, `key`, …) defaults to -1, a value the random
 * inputs never contain, so searches run to the end: Big-O is usually quoted
 * for the worst case.
 */
export function guessInput(name: string, index: number): InputSpec {
  const lower = name.toLowerCase();
  const kind = (k: InputKind): InputSpec => ({ kind: k, constant: "0" });
  if (/^(n|num|count|size|len|length|limit|steps|levels|depth)$/.test(lower)) return kind("number-n");
  if (/^(s|str|string|text|word|txt|sentence|pattern)$/.test(lower)) return kind("string-random");
  if (/^(target|x|key|needle|goal|sum|search|find|query)$/.test(lower)) return { kind: "constant", constant: "-1" };
  if (/^(val|value|k|m|start|end)$/.test(lower)) return kind("number-random");
  if (/(arr|nums|list|items|values|data|array|numbers|heights|prices|input|^a$|^b$)/.test(lower)) {
    return kind("array-random");
  }
  return kind(index === 0 ? "array-random" : "number-random");
}
