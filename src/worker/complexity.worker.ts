/// <reference lib="webworker" />
/**
 * Complexity Worker
 *
 * Measures how many steps a function in the user's code takes as its input
 * grows.  Receives instrumented code plus the function and input kinds,
 * posts each measurement as it finishes (so the chart fills in live), then a
 * final message with the reason growth stopped.
 *
 * Uses the same sandbox as the executor worker.  A new worker is created for
 * every measurement and terminated afterwards.
 */

import { runMeasurement, type MeasurePoint, type MeasureRequest, type StopReason } from "../complexity/measureCore";
import { lockDownWorkerGlobals, SHADOWED_GLOBALS } from "./sandbox";

declare const self: DedicatedWorkerGlobalScope;

export type ComplexityWorkerResponse =
  | { type: "point"; point: MeasurePoint }
  | { type: "done"; stop: StopReason }
  | { type: "failed"; message: string };

lockDownWorkerGlobals(self);

const post = (msg: ComplexityWorkerResponse) => self.postMessage(msg);

self.onmessage = (event: MessageEvent<MeasureRequest>) => {
  try {
    const outcome = runMeasurement(event.data, {
      onPoint: (point) => post({ type: "point", point }),
      shadowed: SHADOWED_GLOBALS,
    });
    post(outcome.ok ? { type: "done", stop: outcome.stop } : { type: "failed", message: outcome.message });
  } catch (e) {
    post({ type: "failed", message: e instanceof Error ? e.message : String(e) });
  }
};
