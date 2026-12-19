/**
 * Main-thread entry point for measuring complexity: instruments the code,
 * runs it in a fresh complexity worker, and streams measurements back.
 *
 * Safety net: if the worker hasn't finished after HARD_TIMEOUT_MS (a single
 * call stuck in a built-in like a huge `sort`), it is terminated and the
 * points received so far are kept.
 */

import ComplexityWorker from "../worker/complexity.worker?worker";
import type { ComplexityWorkerResponse } from "../worker/complexity.worker";
import { transformCode } from "../services/transformer";
import type { InputSpec } from "./inputs";
import type { MeasurePoint, StopReason } from "./measureCore";

const HARD_TIMEOUT_MS = 10_000;

export type MeasureResult =
  | { ok: true; points: MeasurePoint[]; stop: StopReason | { type: "cancelled" | "timeout" } }
  | { ok: false; message: string };

export interface MeasureHandle {
  result: Promise<MeasureResult>;
  cancel: () => void;
}

export function measureComplexity(
  code: string,
  fnName: string,
  inputs: InputSpec[],
  onPoint: (p: MeasurePoint) => void,
): MeasureHandle {
  const tx = transformCode(code);
  if (!tx.success) {
    const line = tx.error.line ? ` (line ${tx.error.line})` : "";
    return { result: Promise.resolve({ ok: false, message: `Syntax error${line}: ${tx.error.message}` }), cancel: () => {} };
  }

  const worker = new ComplexityWorker();
  const points: MeasurePoint[] = [];
  let settle: (r: MeasureResult) => void = () => {};
  let settled = false;

  const finish = (r: MeasureResult) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    worker.terminate();
    settle(r);
  };

  const result = new Promise<MeasureResult>((resolve) => {
    settle = resolve;
  });
  const timer = setTimeout(() => finish({ ok: true, points, stop: { type: "timeout" } }), HARD_TIMEOUT_MS);

  worker.onmessage = (e: MessageEvent<ComplexityWorkerResponse>) => {
    const msg = e.data;
    if (msg.type === "point") {
      points.push(msg.point);
      onPoint(msg.point);
    } else if (msg.type === "done") {
      finish({ ok: true, points, stop: msg.stop });
    } else {
      finish({ ok: false, message: msg.message });
    }
  };
  worker.onerror = (e) => finish({ ok: false, message: e.message || "The measurement worker crashed." });
  worker.postMessage({ code: tx.transformedCode, fnName, inputs });

  return { result, cancel: () => finish({ ok: true, points, stop: { type: "cancelled" } }) };
}
