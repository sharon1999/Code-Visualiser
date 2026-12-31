/**
 * Turns the snapshots on screen into the facts the AI server needs to explain a
 * step. The server builds the prompt from these facts; the browser never sends
 * a prompt of its own.
 *
 * Values go as short text (`[1, 2, 3]`, `{val: 1, next: {…}}`), made by the same
 * `formatValue` the editor's inline values use, so heap references never leave
 * the browser.
 */

import { formatValue, isFunctionValue, type FormatOptions } from "../debugger/inlineValues";
import type { ExecutionSnapshot } from "../types";

/** What the server receives about one step. Mirrors `StepContext` in server/explainer.ts. */
export interface StepContext {
  /** Function names, outermost first. */
  callStack: string[];
  /** Every variable before this step, or null at the first step. */
  before: Record<string, string> | null;
  /** Every variable after this step. */
  after: Record<string, string>;
  /** What the program printed during this step. */
  console: string[];
}

/** Kept within the server's STEP_LIMITS, so a normal program is never refused. */
export const STEP_CONTEXT_LIMITS = {
  variables: 100,
  nameChars: 100,
  valueChars: 300,
  frames: 50,
  consoleLines: 20,
};

/** Enough to show small arrays and objects whole, short enough to keep tokens down. */
const AI_FORMAT: FormatOptions = { maxDepth: 2, maxItems: 10, maxLength: 200 };

function variablesOf(snapshot: ExecutionSnapshot): Record<string, string> {
  const result: Record<string, string> = {};
  let count = 0;
  for (const [name, value] of Object.entries(snapshot.variables)) {
    if (count >= STEP_CONTEXT_LIMITS.variables) break;
    // Functions are noise for a beginner's explanation: `bubbleSort = ƒ bubbleSort()`.
    if (isFunctionValue(value, snapshot.heap)) continue;
    if (name.length > STEP_CONTEXT_LIMITS.nameChars) continue;
    result[name] = formatValue(value, snapshot.heap, AI_FORMAT);
    count++;
  }
  return result;
}

function shorten(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/** The facts about `current`, the step on screen, compared with the step before it. */
export function buildStepContext(
  current: ExecutionSnapshot,
  previous: ExecutionSnapshot | undefined,
): StepContext {
  // `console` holds everything printed so far, so this step's output is the new tail.
  const printed = current.console.slice(previous?.console.length ?? 0);

  return {
    callStack: current.callStack
      .map((frame) => shorten(frame.functionName, STEP_CONTEXT_LIMITS.nameChars))
      .slice(-STEP_CONTEXT_LIMITS.frames),
    before: previous ? variablesOf(previous) : null,
    after: variablesOf(current),
    console: printed
      .slice(-STEP_CONTEXT_LIMITS.consoleLines)
      .map((line) => shorten(line, STEP_CONTEXT_LIMITS.valueChars)),
  };
}
