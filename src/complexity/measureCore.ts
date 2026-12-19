/**
 * The measurement loop, kept free of worker APIs so it can be unit-tested.
 *
 * Runs transformer-instrumented code once (to define its functions), then
 * calls the chosen function on inputs of growing size n.  Every `__capture`
 * call the transformer injected counts as one step, so a "step" is one
 * executed statement or loop iteration of the user's code.
 *
 * Growth stops at the first of: the largest size, a run passing the step
 * limit, the total time budget, or an error.
 */

import { generateInput, mulberry32, seedFor, type InputSpec } from "./inputs";

export interface MeasureLimits {
  /** Largest input size tried. */
  maxN: number;
  /** A single call that runs more steps than this ends the measurement. */
  stepsPerRun: number;
  /** Budget for all calls together, in milliseconds. */
  totalMs: number;
  /** Step budget for the program's own top-level code. */
  topLevelSteps: number;
}

export const DEFAULT_LIMITS: MeasureLimits = {
  maxN: 100_000,
  stepsPerRun: 3_000_000,
  totalMs: 4_000,
  topLevelSteps: 1_000_000,
};

export interface MeasurePoint {
  n: number;
  steps: number;
  ms: number;
}

export type StopReason =
  | { type: "max-size"; n: number }
  | { type: "step-limit"; n: number }
  | { type: "time-limit"; n: number }
  | { type: "error"; n: number; message: string };

export interface MeasureRequest {
  /** Instrumented code from `transformCode`. */
  code: string;
  fnName: string;
  inputs: InputSpec[];
  limits?: Partial<MeasureLimits>;
}

export type MeasureOutcome =
  | { ok: true; points: MeasurePoint[]; stop: StopReason }
  | { ok: false; message: string };

/** Hook parameters the instrumented code expects, in order. */
export const HOOK_NAMES = [
  "console",
  "__capture",
  "__trackVar",
  "__enterScope",
  "__exitScope",
  "__enterLoop",
  "__exitLoop",
] as const;

/**
 * Input sizes: every n from 1 to 16, then growing 1.5× each time
 * (24, 36, 54, …).  The dense start gives fast-growing functions enough
 * points before they hit the step limit.
 */
export function inputSizes(maxN: number): number[] {
  const sizes: number[] = [];
  for (let n = 1; n <= maxN; n = n < 16 ? n + 1 : Math.round(n * 1.5)) sizes.push(n);
  return sizes;
}

class StepLimit extends Error {}

const errorMessage = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e));

export function runMeasurement(
  req: MeasureRequest,
  options: {
    onPoint?: (p: MeasurePoint) => void;
    now?: () => number;
    /** Extra parameter names to shadow with `undefined` (sandboxing). */
    shadowed?: readonly string[];
  } = {},
): MeasureOutcome {
  const limits = { ...DEFAULT_LIMITS, ...req.limits };
  const now = options.now ?? (() => performance.now());
  const shadowed = options.shadowed ?? [];

  if (!/^[A-Za-z_$][\w$]*$/.test(req.fnName)) {
    return { ok: false, message: `"${req.fnName}" isn't a function name.` };
  }

  // Fixed values must parse before anything runs.
  for (const spec of req.inputs) {
    if (spec.kind !== "constant") continue;
    try {
      JSON.parse(spec.constant?.trim() || "null");
    } catch {
      return { ok: false, message: `The fixed value ${spec.constant} isn't valid JSON.` };
    }
  }

  let steps = 0;
  let cap = limits.topLevelSteps;
  const count = () => {
    if (++steps > cap) throw new StepLimit();
  };
  const noop = () => {};
  const silentConsole = new Proxy({}, { get: () => noop });

  // ── Define the functions by running the program once ──────────────────────
  let fn: unknown;
  try {
    const body = `${req.code}\n;return typeof ${req.fnName} === "function" ? ${req.fnName} : undefined;`;
    const program = new Function(...HOOK_NAMES, ...shadowed, body);
    fn = program(silentConsole, count, noop, noop, noop, noop, noop, ...shadowed.map(() => undefined));
  } catch (e) {
    if (e instanceof StepLimit) {
      return {
        ok: false,
        message: `The program's top-level code ran more than ${limits.topLevelSteps.toLocaleString("en-US")} steps before the measurement could start.`,
      };
    }
    return { ok: false, message: `The program's top-level code threw ${errorMessage(e)}` };
  }
  if (typeof fn !== "function") {
    return { ok: false, message: `${req.fnName} isn't defined as a function at the top level.` };
  }
  const target = fn as (...args: unknown[]) => unknown;

  // ── Call it at growing sizes ──────────────────────────────────────────────
  const points: MeasurePoint[] = [];
  const started = now();
  let stop: StopReason | null = null;

  for (const n of inputSizes(limits.maxN)) {
    if (now() - started > limits.totalMs) {
      stop = { type: "time-limit", n };
      break;
    }
    const rng = mulberry32(seedFor(n));
    const args = req.inputs.map((spec) => generateInput(spec, n, rng));

    steps = 0;
    cap = limits.stepsPerRun;
    const t0 = now();
    try {
      target(...args);
    } catch (e) {
      stop = e instanceof StepLimit ? { type: "step-limit", n } : { type: "error", n, message: errorMessage(e) };
      break;
    }
    const point = { n, steps, ms: now() - t0 };
    points.push(point);
    options.onPoint?.(point);
  }

  return { ok: true, points, stop: stop ?? { type: "max-size", n: points.at(-1)?.n ?? 0 } };
}
