/**
 * The Explain button and the card that shows its answer. Both take their state
 * as props from `useExplainStep`, which PlaybackController calls, so they stay
 * plain display components like the rest of the playback toolbar.
 */

import React from "react";
import { Loader2, Sparkles, X } from "lucide-react";
import type { ExplainState } from "./useExplainStep";

interface ExplainButtonProps {
  state: ExplainState;
  unavailableReason: string | null;
  onExplain: () => void;
}

export const ExplainButton = React.memo(function ExplainButton({
  state,
  unavailableReason,
  onExplain,
}: ExplainButtonProps) {
  const loading = state.status === "loading" || state.status === "streaming";
  const label = unavailableReason ?? "Explain this step with AI";
  return (
    <button
      onClick={onExplain}
      disabled={unavailableReason !== null || loading}
      aria-label={label}
      title={label}
      className="
        flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-medium
        bg-slate-800/80 border-slate-700 text-slate-200
        hover:border-teal-500 hover:text-white hover:bg-slate-700
        transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-teal-400
        disabled:opacity-40 disabled:cursor-not-allowed
      "
    >
      {loading ? (
        <Loader2 size={14} className="animate-spin" aria-hidden="true" />
      ) : (
        <Sparkles size={14} className="text-teal-400" aria-hidden="true" />
      )}
      {loading ? "Explaining…" : "Explain"}
    </button>
  );
});

/**
 * Models write names and values in `backticks`, as in Markdown. Show those as
 * code and everything else as plain text. Nothing is parsed as HTML.
 */
function withInlineCode(text: string): React.ReactNode[] {
  return text.split(/`([^`\n]+)`/).map((part, index) =>
    index % 2 === 1 ? (
      <code key={index} className="px-1 rounded bg-slate-800 font-mono text-[0.85em] text-teal-300">
        {part}
      </code>
    ) : (
      part
    ),
  );
}

interface ExplainCardProps {
  state: ExplainState;
  line?: number;
  onDismiss: () => void;
}

export const ExplainCard = React.memo(function ExplainCard({ state, line, onDismiss }: ExplainCardProps) {
  if (state.status === "idle" || state.status === "loading") return null;

  const isError = state.status === "error";
  const streaming = state.status === "streaming";
  return (
    <div
      role="status"
      aria-live="polite"
      className={`
        relative rounded-lg border px-3 py-2 pr-8 text-sm leading-relaxed
        ${isError ? "border-rose-800/70 bg-rose-950/40 text-rose-200" : "border-teal-800/60 bg-teal-950/30 text-slate-200"}
      `}
    >
      <button
        onClick={onDismiss}
        aria-label="Close explanation"
        title="Close"
        className="absolute top-2 right-2 text-slate-500 hover:text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-400 rounded"
      >
        <X size={14} aria-hidden="true" />
      </button>

      {isError ? (
        <p>{state.message}</p>
      ) : (
        <>
          <p>
            {line !== undefined && <span className="font-mono text-xs text-teal-400 mr-2">L{line}</span>}
            {withInlineCode(state.text)}
            {/* A blinking cursor while the model is still writing. */}
            {streaming && (
              <span
                aria-hidden="true"
                className="inline-block w-1.5 h-3.5 ml-0.5 -mb-0.5 bg-teal-400 animate-pulse"
              />
            )}
            {state.status === "done" && state.truncated && <span className="text-slate-500"> …</span>}
          </p>
          {/* For you while you build: what each call costs. Visitors don't see it. */}
          {import.meta.env.DEV && state.status === "done" && (
            <p className="mt-1 font-mono text-[11px] text-slate-500">
              {state.usage.inputTokens} in · {state.usage.outputTokens} out · $
              {state.usage.costUsd.toFixed(5)} · {state.remainingToday} left today
            </p>
          )}
        </>
      )}
    </div>
  );
});
