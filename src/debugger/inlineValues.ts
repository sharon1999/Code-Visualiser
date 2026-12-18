/**
 * Debugger helpers — pure functions behind the editor's debug view.
 *
 * - `formatValue`        renders a snapshot value (resolving heap refs) as a
 *                        short JS-like string: `[1, 2, 3]`, `{val: 1, next: {…}}`.
 * - `buildCodeIndex`     parses the source once and records where every
 *                        function starts/ends and which variable names appear
 *                        on each line.
 * - `computeInlineValues` decides which `name = value` labels to show on which
 *                        lines for the current snapshot, VS Code style.
 *
 * The worker keeps variables in one flat store (no per-scope maps), so labels
 * are limited to the function that is currently executing: the innermost call
 * stack frame, or top-level code when no function is running.
 */

import traverse from "@babel/traverse";
import * as t from "@babel/types";
import { parseCode } from "../services/parser";
import type { ExecutionSnapshot, HeapEntry, StackFrame } from "../types";

// ─── Value formatting ─────────────────────────────────────────────────────────

export interface FormatOptions {
  /** How many levels of nested objects/arrays to expand. */
  maxDepth: number;
  /** Items shown per array / object / map / set before `…`. */
  maxItems: number;
  /** Hard cap on the returned string length. */
  maxLength: number;
}

/** Compact: for labels at the end of editor lines. */
export const INLINE_FORMAT: FormatOptions = { maxDepth: 1, maxItems: 6, maxLength: 48 };

/** Roomy: for the hover card. */
export const HOVER_FORMAT: FormatOptions = { maxDepth: 6, maxItems: 50, maxLength: 4000 };

/** Deep enough to notice changes below what the inline label shows. */
const COMPARE_FORMAT: FormatOptions = { maxDepth: 4, maxItems: 100, maxLength: 20000 };

type Heap = Record<string, HeapEntry>;

function heapEntryFor(value: unknown, heap: Heap): HeapEntry | undefined {
  return typeof value === "string" && value.startsWith("@h") ? heap[value] : undefined;
}

/** True when the value is a reference to a function in the heap. */
export function isFunctionValue(value: unknown, heap: Heap): boolean {
  return heapEntryFor(value, heap)?.kind === "function";
}

function formatPrimitive(value: unknown): string {
  if (value === undefined) return "undefined";
  if (typeof value === "string") return JSON.stringify(value);
  return String(value);
}

const IDENT_RE = /^[A-Za-z_$][\w$]*$/;

function formatKey(key: string): string {
  return IDENT_RE.test(key) ? key : JSON.stringify(key);
}

function formatInner(
  value: unknown,
  heap: Heap,
  opts: FormatOptions,
  depth: number,
  seen: Set<string>,
): string {
  const entry = heapEntryFor(value, heap);
  if (!entry) return formatPrimitive(value);

  if (entry.kind === "function") {
    const src = String(entry.value);
    const name = /^(?:async\s+)?function\s*\*?\s*([\w$]+)/.exec(src)?.[1];
    return name ? `ƒ ${name}()` : "ƒ";
  }
  if (entry.kind === "other") return String(entry.value);

  if (seen.has(entry.id)) return "<circular>";
  const items = (entry.value ?? []) as unknown[];
  const fields = (entry.value ?? {}) as Record<string, unknown>;

  if (depth >= opts.maxDepth) {
    switch (entry.kind) {
      case "array": return items.length === 0 ? "[]" : `[…${items.length}]`;
      case "map": return `Map(${items.length}) {…}`;
      case "set": return `Set(${items.length}) {…}`;
      default: return Object.keys(fields).length === 0 ? "{}" : "{…}";
    }
  }

  seen.add(entry.id);
  const sub = (v: unknown) => formatInner(v, heap, opts, depth + 1, seen);
  const list = (parts: string[], total: number) =>
    total > opts.maxItems ? [...parts.slice(0, opts.maxItems), "…"] : parts;

  let out: string;
  switch (entry.kind) {
    case "array":
      out = `[${list(items.slice(0, opts.maxItems).map(sub), items.length).join(", ")}]`;
      break;
    case "set":
      out = `Set(${items.length}) {${list(items.slice(0, opts.maxItems).map(sub), items.length).join(", ")}}`;
      break;
    case "map": {
      const pairs = items
        .slice(0, opts.maxItems)
        .map((pair) => (Array.isArray(pair) ? `${sub(pair[0])} => ${sub(pair[1])}` : sub(pair)));
      out = `Map(${items.length}) {${list(pairs, items.length).join(", ")}}`;
      break;
    }
    default: {
      const keys = Object.keys(fields);
      const parts = keys.slice(0, opts.maxItems).map((k) => `${formatKey(k)}: ${sub(fields[k])}`);
      out = `{${list(parts, keys.length).join(", ")}}`;
    }
  }
  seen.delete(entry.id);
  return out;
}

/** Render a snapshot value as a JS-like string, resolving heap refs. */
export function formatValue(value: unknown, heap: Heap, opts: FormatOptions = INLINE_FORMAT): string {
  const s = formatInner(value, heap, opts, 0, new Set());
  return s.length > opts.maxLength ? `${s.slice(0, opts.maxLength - 1)}…` : s;
}

/** Short type label for the hover card: `number`, `array(6)`, `Map(2)`, … */
export function describeType(value: unknown, heap: Heap): string {
  const entry = heapEntryFor(value, heap);
  if (!entry) return value === null ? "null" : typeof value;
  const n = Array.isArray(entry.value) ? entry.value.length : 0;
  switch (entry.kind) {
    case "array": return `array(${n})`;
    case "map": return `Map(${n})`;
    case "set": return `Set(${n})`;
    default: return entry.kind;
  }
}

// ─── Code index ───────────────────────────────────────────────────────────────

export interface FunctionRange {
  /** 1-based line of the function node (matches `StackFrame.line`). */
  startLine: number;
  endLine: number;
}

export interface CodeIndex {
  functions: FunctionRange[];
  /** Variable names (bindings and references) appearing on each 1-based line, in order. */
  identifiers: Map<number, string[]>;
  lineCount: number;
}

/** Parse `code` once for the debug view. Returns null on a syntax error. */
export function buildCodeIndex(code: string): CodeIndex | null {
  const parsed = parseCode(code);
  if (!parsed.success) return null;

  const functions: FunctionRange[] = [];
  const identifiers = new Map<number, string[]>();

  traverse(parsed.ast, {
    Function(path) {
      const loc = path.node.loc;
      if (loc) functions.push({ startLine: loc.start.line, endLine: loc.end.line });
    },
    Identifier(path) {
      // Skip property names (`obj.next`, `{ val: 1 }`), labels, etc.
      const { node, parent } = path;
      const grandparent = path.parentPath?.parent;
      const isVariable =
        t.isReferenced(node, parent, grandparent) || t.isBinding(node, parent, grandparent);
      if (!isVariable) return;
      const line = path.node.loc?.start.line;
      if (line == null) return;
      const names = identifiers.get(line) ?? [];
      if (!names.includes(path.node.name)) names.push(path.node.name);
      identifiers.set(line, names);
    },
  });

  return { functions, identifiers, lineCount: code.split("\n").length };
}

// ─── Region of the executing function ────────────────────────────────────────

/**
 * Lines that belong to the code currently executing: the body of the function
 * in the innermost stack frame (minus nested functions), or top-level code
 * (outside every function) when no function is on the stack.
 */
export function linesInCurrentScope(index: CodeIndex, callStack: StackFrame[]): Set<number> {
  const top = [...callStack].reverse().find((f) => f.functionName !== "<global>");
  const lines = new Set<number>();

  let outer: FunctionRange | null = null;
  if (top?.line != null) {
    // Innermost (shortest) function starting on the frame's line.
    outer = index.functions
      .filter((f) => f.startLine === top.line)
      .sort((a, b) => a.endLine - b.endLine)[0] ?? null;
  }

  const from = outer ? outer.startLine : 1;
  const to = outer ? outer.endLine : index.lineCount;
  for (let line = from; line <= to; line++) lines.add(line);

  // Remove functions nested inside the region (for top level: all functions).
  for (const f of index.functions) {
    if (f === outer) continue;
    const nested = outer ? f.startLine >= outer.startLine && f.endLine <= outer.endLine : true;
    if (!nested) continue;
    // A one-line function shares its line with surrounding code; keep that line.
    if (f.startLine === f.endLine) continue;
    for (let line = f.startLine; line <= f.endLine; line++) lines.delete(line);
  }
  return lines;
}

// ─── Inline values ────────────────────────────────────────────────────────────

export interface InlineValuePart {
  name: string;
  text: string;
  /** Value differs from the previous snapshot (or just appeared). */
  changed: boolean;
}

export interface InlineValueLine {
  line: number;
  parts: InlineValuePart[];
  /** Some names on the line were left out to keep the labels short. */
  truncated: boolean;
}

/** Labels on one line stop after roughly this many characters (`a = 1, b = 2`). */
export const MAX_LINE_LABEL_CHARS = 80;

/** `name = value` labels for every line of the executing scope. */
export function computeInlineValues(
  index: CodeIndex,
  snapshot: ExecutionSnapshot,
  previous?: ExecutionSnapshot,
  opts: FormatOptions = INLINE_FORMAT,
  /** Label budget in characters: one number for every line, or per line. */
  maxLineChars: number | ((line: number) => number) = MAX_LINE_LABEL_CHARS,
): InlineValueLine[] {
  const budgetFor = typeof maxLineChars === "function" ? maxLineChars : () => maxLineChars;
  const scope = linesInCurrentScope(index, snapshot.callStack);
  const result: InlineValueLine[] = [];
  const vars = snapshot.variables;

  for (const line of [...scope].sort((a, b) => a - b)) {
    const names = index.identifiers.get(line);
    if (!names) continue;
    const parts: InlineValuePart[] = [];
    let used = 0;
    let truncated = false;
    const budget = budgetFor(line);
    for (const name of names) {
      if (!Object.hasOwn(vars, name)) continue;
      const value = vars[name];
      if (isFunctionValue(value, snapshot.heap)) continue;
      const text = formatValue(value, snapshot.heap, opts);
      const changed =
        previous !== undefined &&
        (!Object.hasOwn(previous.variables, name) ||
          formatValue(previous.variables[name], previous.heap, COMPARE_FORMAT) !==
            formatValue(value, snapshot.heap, COMPARE_FORMAT));
      const cost = name.length + 3 + text.length + (parts.length > 0 ? 3 : 0);
      if (parts.length > 0 && used + cost > budget) {
        truncated = true;
        break;
      }
      used += cost;
      parts.push({ name, text, changed });
    }
    if (parts.length > 0) result.push({ line, parts, truncated });
  }
  return result;
}
