/** Display helpers for the complexity panel. */

import type { FitConfidence, ModelId } from "./fit";
import type { StopReason } from "./measureCore";
import type { MeasureResult } from "./measureService";

export const MODEL_NAMES: Record<ModelId, string> = {
  "1": "constant",
  "log n": "logarithmic",
  n: "linear",
  "n log n": "n log n",
  "n²": "quadratic",
  "n³": "cubic",
  "2ⁿ": "exponential",
};

export const CONFIDENCE_LABEL: Record<FitConfidence, string> = {
  clear: "Clear fit",
  likely: "Likely",
  close: "Close call",
};

export const fmt = (v: number) => Math.round(v).toLocaleString("en-US");

const compactFmt = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
/** Axis ticks: in full under 10,000, compact (10K, 1.5M) above. */
export const fmtTick = (v: number, axisMax: number) => (axisMax >= 10_000 ? compactFmt.format(v) : fmt(v));

export const fmtMs = (ms: number) => (ms < 1 ? `${ms.toFixed(2)} ms` : ms < 100 ? `${ms.toFixed(1)} ms` : `${fmt(ms)} ms`);

type Stop = StopReason | { type: "cancelled" | "timeout" };
export function describeStop(stop: Stop, stepsPerRun: number): string {
  switch (stop.type) {
    case "max-size":
      return `Measured up to n = ${fmt(stop.n)}, the largest size tried.`;
    case "step-limit":
      if (stop.n === 1) return `Even at n = 1, one call ran more than ${fmt(stepsPerRun)} steps. Is there an infinite loop?`;
      return `Stopped growing at n = ${fmt(stop.n)}: one call passed ${fmt(stepsPerRun)} steps.`;
    case "time-limit":
      return `Stopped at n = ${fmt(stop.n)}: the time budget ran out.`;
    case "error":
      return `Stopped at n = ${fmt(stop.n)}: the function threw ${stop.message}`;
    case "cancelled":
      return "Stopped by you.";
    case "timeout":
      return "Stopped after 10 seconds: a single call took too long.";
  }
}

export type { MeasureResult };
