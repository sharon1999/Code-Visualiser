/**
 * CallStackPanel
 *
 * Debugger-style call stack for the current snapshot: the running function on
 * top, each caller below it, and top-level code at the bottom.  Recursive
 * calls (e.g. `insert` inside `insert`) show as separate frames, so you can
 * see how deep the recursion is at every step.
 */

import React from "react";
import type { ExecutionSnapshot } from "../types";
import { GLASS_CARD, GLASS_HEADER } from "../visualizers/shared/tokens";

interface Props {
  snapshot: ExecutionSnapshot;
}

const CallStackPanel = React.memo(function CallStackPanel({ snapshot }: Props) {
  const frames = snapshot.callStack.filter((f) => f.functionName !== "<global>").reverse();
  const rows = [
    ...frames.map((f) => ({ name: f.functionName, detail: f.line != null ? `defined L${f.line}` : "" })),
    { name: "(top level)", detail: "" },
  ];

  return (
    <section className={`${GLASS_CARD} p-4`} aria-label="Call stack">
      <div className={GLASS_HEADER}>
        Call stack <span className="text-slate-600 normal-case tracking-normal">({rows.length})</span>
      </div>
      <ol className="flex flex-col gap-1 font-mono text-xs">
        {rows.map((row, i) => (
          <li
            key={`${i}-${row.name}`}
            className={`flex items-center gap-2 rounded-md px-2 py-1 ${
              i === 0 ? "bg-amber-400/10 text-amber-200" : "text-slate-400"
            }`}
          >
            <span className={`w-2 text-[10px] ${i === 0 ? "text-amber-400" : "text-transparent"}`} aria-hidden="true">
              ▶
            </span>
            <span className="flex-1 truncate">{row.name}</span>
            {i === 0 && <span className="text-amber-400/80">L{snapshot.line}</span>}
            {i !== 0 && row.detail && <span className="text-slate-600">{row.detail}</span>}
          </li>
        ))}
      </ol>
    </section>
  );
});

export default CallStackPanel;
