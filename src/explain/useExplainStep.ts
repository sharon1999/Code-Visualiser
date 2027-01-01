/**
 * useExplainStep
 *
 * The state behind the Explain button: ask the AI server about the step on
 * screen, and forget the answer as soon as the step changes, since it would
 * describe a different step. A request still in flight is cancelled then too.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useAppSelector } from "../hooks/storeHooks";
import { selectCurrentSnapshot, selectPreviousSnapshot } from "../store/playback/selectors";
import { MAX_CODE_CHARS, requestExplanation, type ExplainUsage } from "./explainClient";
import { buildStepContext } from "./stepContext";

export type ExplainState =
  | { status: "idle" }
  | { status: "loading" }
  /** The answer so far, while the model is still writing it. */
  | { status: "streaming"; text: string }
  | { status: "done"; text: string; truncated: boolean; usage: ExplainUsage; remainingToday: number }
  | { status: "error"; message: string };

export interface ExplainStep {
  state: ExplainState;
  /** Why the button is disabled, or null when it can be pressed. */
  unavailableReason: string | null;
  explain: () => void;
  dismiss: () => void;
}

export function useExplainStep(): ExplainStep {
  const current = useAppSelector(selectCurrentSnapshot);
  const previous = useAppSelector(selectPreviousSnapshot);
  // The code the snapshots came from, not whatever the editor holds now.
  const code = useAppSelector((state) => state.editor.lastRunCode);

  const [state, setState] = useState<ExplainState>({ status: "idle" });
  const controller = useRef<AbortController | null>(null);

  const cancel = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
  }, []);

  // A new step, or a new run: the old answer no longer applies.
  useEffect(() => {
    cancel();
    setState({ status: "idle" });
  }, [current, code, cancel]);

  // Don't leave a request running after the component goes away.
  useEffect(() => cancel, [cancel]);

  let unavailableReason: string | null = null;
  if (!current || code === null) unavailableReason = "Run your code first";
  else if (code.length > MAX_CODE_CHARS) {
    unavailableReason = `Explain works on programs up to ${MAX_CODE_CHARS.toLocaleString()} characters`;
  }

  const explain = useCallback(() => {
    if (!current || code === null || code.length > MAX_CODE_CHARS) return;
    cancel();
    const own = new AbortController();
    controller.current = own;
    setState({ status: "loading" });

    let soFar = "";
    requestExplanation(
      { code, line: current.line, step: buildStepContext(current, previous) },
      {
        signal: own.signal,
        // Show each piece as it arrives, so the answer appears as it's written.
        onText: (piece) => {
          if (own.signal.aborted) return;
          soFar += piece;
          setState({ status: "streaming", text: soFar });
        },
      },
    )
      .then((result) => {
        if (own.signal.aborted) return;
        setState(
          result.ok
            ? {
                status: "done",
                text: result.explanation,
                truncated: result.truncated,
                usage: result.usage,
                remainingToday: result.remainingToday,
              }
            : { status: "error", message: result.error },
        );
      })
      .catch(() => {
        // Only an abort gets here, and an aborted request has nothing to show.
      })
      .finally(() => {
        if (controller.current === own) controller.current = null;
      });
  }, [current, previous, code, cancel]);

  const dismiss = useCallback(() => {
    cancel();
    setState({ status: "idle" });
  }, [cancel]);

  return { state, unavailableReason, explain, dismiss };
}
