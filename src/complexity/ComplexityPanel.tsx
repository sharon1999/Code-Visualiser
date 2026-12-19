/**
 * Measured Big-O: pick a function and an input kind for each parameter, then
 * measure how its step count grows with n and see which curve fits.
 */

import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Gauge, Square, Table2, LineChart } from "lucide-react";
import { useAppSelector } from "../hooks/storeHooks";
import { defaultFunction, findMeasurableFunctions, type MeasurableFunction } from "./functions";
import { INPUT_KINDS, guessInput, type InputKind, type InputSpec } from "./inputs";
import { fitComplexity, growthOnDoubling, MIN_POINTS, predict } from "./fit";
import { DEFAULT_LIMITS, type MeasurePoint } from "./measureCore";
import { measureComplexity, type MeasureHandle, type MeasureResult } from "./measureService";
import { CONFIDENCE_LABEL, MODEL_NAMES, describeStop, fmt, fmtMs } from "./format";
import ComplexityChart, { FIT_COLOR, MEASURED_COLOR } from "./ComplexityChart";

interface Measurement {
  code: string;
  fnName: string;
  points: MeasurePoint[];
  result: MeasureResult | null; // null while running
}

const selectClass =
  "w-full rounded-md border border-white/10 bg-zinc-900 px-2 py-1 text-xs text-zinc-200 focus:outline-none focus:ring-1 focus:ring-sky-500";

const ComplexityPanel: React.FC = () => {
  const code = useAppSelector((s) => s.editor.code);
  const deferredCode = useDeferredValue(code);
  const functions = useMemo(() => findMeasurableFunctions(deferredCode), [deferredCode]);

  const [fnName, setFnName] = useState<string | null>(null);
  // Input choices, keyed "fn:param", kept while the user edits the code.
  const [choices, setChoices] = useState<Record<string, InputSpec>>({});
  const [measurement, setMeasurement] = useState<Measurement | null>(null);
  const [view, setView] = useState<"chart" | "table">("chart");
  const handle = useRef<MeasureHandle | null>(null);

  const selected: MeasurableFunction | undefined =
    functions.find((f) => f.name === fnName) ?? defaultFunction(functions);

  const specFor = (fn: MeasurableFunction, param: string, i: number): InputSpec =>
    choices[`${fn.name}:${param}`] ?? guessInput(param, i);

  const setSpec = (param: string, spec: InputSpec) =>
    selected && setChoices((c) => ({ ...c, [`${selected.name}:${param}`]: spec }));

  useEffect(() => () => handle.current?.cancel(), []);

  const running = measurement !== null && measurement.result === null;

  const start = () => {
    if (!selected) return;
    handle.current?.cancel();
    const inputs = selected.params.map((p, i) => specFor(selected, p, i));
    const run: Measurement = { code, fnName: selected.name, points: [], result: null };
    setMeasurement(run);
    const h = measureComplexity(code, selected.name, inputs, (point) =>
      setMeasurement((m) => (m && m.result === null ? { ...m, points: [...m.points, point] } : m)),
    );
    handle.current = h;
    h.result.then((result) => {
      if (handle.current !== h) return;
      handle.current = null;
      setMeasurement((m) => (m ? { ...m, result, points: result.ok ? result.points : m.points } : m));
    });
  };

  const points = useMemo(() => measurement?.points ?? [], [measurement]);
  const fit = useMemo(() => fitComplexity(points), [points]);
  const growth = useMemo(() => (fit ? growthOnDoubling(points) : null), [fit, points]);
  const failed = measurement?.result && !measurement.result.ok ? measurement.result.message : null;
  const stale = measurement !== null && !running && measurement.code !== code;

  return (
    <div className="h-full flex min-h-0" data-testid="complexity-panel">
      {/* ── Controls ─────────────────────────────────────────────────────── */}
      <div className="w-64 flex-shrink-0 border-r border-border p-3 overflow-y-auto overflow-x-hidden space-y-3">
        {functions.length === 0 ? (
          <p className="text-xs text-muted-foreground leading-relaxed">
            No top-level functions found. Measure works on a function such as{" "}
            <code className="text-zinc-300">function sort(arr) {"{ … }"}</code>.
          </p>
        ) : (
          <>
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Function</span>
              <select
                id="complexity-function"
                className={selectClass}
                value={selected?.name}
                onChange={(e) => setFnName(e.target.value)}
                disabled={running}
              >
                {functions.map((f) => (
                  <option key={f.name} value={f.name}>
                    {f.name}({f.params.join(", ")})
                  </option>
                ))}
              </select>
            </label>

            {selected && selected.params.length > 0 && (
              <fieldset className="space-y-2" disabled={running}>
                <legend className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                  Inputs
                </legend>
                {selected.params.map((param, i) => {
                  const spec = specFor(selected, param, i);
                  return (
                    <div key={param} className="space-y-1">
                      <div className="flex items-center gap-2">
                        <code className="w-16 flex-shrink-0 truncate text-xs text-zinc-300" title={param}>
                          {param}
                        </code>
                        <select
                          aria-label={`Input for ${param}`}
                          className={selectClass}
                          value={spec.kind}
                          onChange={(e) => setSpec(param, { ...spec, kind: e.target.value as InputKind })}
                        >
                          {INPUT_KINDS.map((k) => (
                            <option key={k.kind} value={k.kind} title={k.hint}>
                              {k.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      {spec.kind === "constant" && (
                        <div className="flex items-center gap-2">
                          <span className="w-16 flex-shrink-0" />
                          <input
                            aria-label={`Fixed value for ${param} (JSON)`}
                            className={`${selectClass} min-w-0 font-mono`}
                            value={spec.constant ?? ""}
                            placeholder="JSON, e.g. 0 or [1,2]"
                            onChange={(e) => setSpec(param, { ...spec, constant: e.target.value })}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </fieldset>
            )}

            {running ? (
              <button
                id="btn-stop-measure"
                onClick={() => handle.current?.cancel()}
                className="w-full flex items-center justify-center gap-1.5 rounded-md bg-red-600/20 px-3 py-1.5 text-sm font-medium text-red-400 hover:bg-red-600/30 transition-colors"
              >
                <Square size={13} /> Stop
              </button>
            ) : (
              <button
                id="btn-measure"
                onClick={start}
                disabled={!selected}
                className="w-full flex items-center justify-center gap-1.5 rounded-md bg-sky-600/20 px-3 py-1.5 text-sm font-medium text-sky-400 hover:bg-sky-600/30 transition-colors disabled:opacity-50"
              >
                <Gauge size={15} /> Measure
              </button>
            )}

            <div className="space-y-1.5 text-[11px] leading-relaxed text-muted-foreground">
              <p>
                Calls the function with inputs of growing size n and counts the statements it runs. A built-in such as{" "}
                <code>sort()</code> or <code>includes()</code> counts as one step.
              </p>
              <p>
                Big-O usually means the worst case, so pick inputs that make the function work hardest: for a search,
                a target that isn't there (-1, the default).
              </p>
            </div>
          </>
        )}
      </div>

      {/* ── Result ───────────────────────────────────────────────────────── */}
      <div className="flex-1 min-w-0 flex flex-col p-3 gap-2 overflow-hidden">
        {!measurement ? (
          <div className="flex-1 flex items-center justify-center text-center">
            <div className="max-w-sm space-y-1">
              <p className="text-sm text-zinc-300">Measure how a function's work grows with its input.</p>
              <p className="text-xs text-muted-foreground">
                Pick a function and the kind of input for each parameter, then press Measure. The chart shows the
                steps for each size and the Big-O curve that fits best.
              </p>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-3 flex-shrink-0">
              <div className="min-w-0 space-y-0.5">
                {failed ? (
                  <p className="text-sm text-red-400" role="alert">{failed}</p>
                ) : fit ? (
                  <>
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span className="text-xl font-semibold text-zinc-100" data-testid="complexity-result">
                        {fit.best.model.label}
                      </span>
                      <span className="text-sm text-zinc-300">
                        {running ? "so far · " : ""}
                        {MODEL_NAMES[fit.best.model.id]}
                        {fit.best.base !== undefined && ` (×${fit.best.base.toFixed(2)} per +1 in n)`}
                      </span>
                      {!running && (
                        <span className="rounded border border-white/10 px-1.5 py-px text-[11px] text-zinc-300">
                          {CONFIDENCE_LABEL[fit.confidence]}
                          {fit.confidence !== "clear" && fit.runnerUp && ` · could be ${fit.runnerUp.model.label}`}
                        </span>
                      )}
                    </div>
                    {growth && (
                      <p className="text-xs text-zinc-400 tabular-nums">
                        When n grew {growth.sizeFactor.toFixed(1)}× ({fmt(growth.fromN)} → {fmt(growth.toN)}), steps grew{" "}
                        {growth.stepFactor.toFixed(1)}×.
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-sm text-zinc-300">
                    {running
                      ? "Measuring…"
                      : points.length === 0
                        ? "No measurements."
                        : `Only ${points.length} measurement${points.length === 1 ? "" : "s"}: at least ${MIN_POINTS} are needed to fit a curve.`}
                  </p>
                )}
                {measurement.result?.ok && (
                  <p className="text-xs text-muted-foreground">
                    {measurement.fnName}: {describeStop(measurement.result.stop, DEFAULT_LIMITS.stepsPerRun)}
                  </p>
                )}
                {stale && <p className="text-xs text-amber-300">The code has changed since this measurement.</p>}
              </div>

              <div className="flex items-center gap-3 flex-shrink-0">
                {/* Legend */}
                {points.length > 0 && (
                  <div className="hidden sm:flex items-center gap-3 text-[11px] text-zinc-400">
                    <span className="flex items-center gap-1.5">
                      <span className="inline-block h-2 w-2 rounded-full" style={{ background: MEASURED_COLOR }} />
                      Measured steps
                    </span>
                    {fit && (
                      <span className="flex items-center gap-1.5">
                        <span className="inline-block h-0.5 w-3 rounded" style={{ background: FIT_COLOR }} />
                        Best fit {fit.best.model.label}
                      </span>
                    )}
                  </div>
                )}
                <div className="flex rounded-md border border-white/10 overflow-hidden" role="group" aria-label="View">
                  {(["chart", "table"] as const).map((v) => (
                    <button
                      key={v}
                      onClick={() => setView(v)}
                      aria-pressed={view === v}
                      aria-label={v === "chart" ? "Chart view" : "Table view"}
                      className={`p-1.5 ${view === v ? "bg-white/10 text-zinc-100" : "text-zinc-400 hover:bg-white/5"}`}
                    >
                      {v === "chart" ? <LineChart size={13} /> : <Table2 size={13} />}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex-1 min-h-0">
              {view === "chart" ? (
                <ComplexityChart points={points} fit={fit} />
              ) : (
                <div className="h-full overflow-y-auto">
                  <table className="w-full text-xs tabular-nums">
                    <thead className="sticky top-0 bg-card text-muted-foreground">
                      <tr>
                        <th className="text-right font-medium py-1 pr-4">n</th>
                        <th className="text-right font-medium py-1 pr-4">Steps</th>
                        {fit && <th className="text-right font-medium py-1 pr-4">Fit {fit.best.model.label}</th>}
                        <th className="text-right font-medium py-1 pr-2">Time</th>
                      </tr>
                    </thead>
                    <tbody className="text-zinc-300">
                      {points.map((p) => (
                        <tr key={p.n} className="border-t border-white/5">
                          <td className="text-right py-0.5 pr-4">{fmt(p.n)}</td>
                          <td className="text-right py-0.5 pr-4">{fmt(p.steps)}</td>
                          {fit && (
                            <td className="text-right py-0.5 pr-4 text-zinc-400">
                              {fmt(Math.max(0, predict(fit.best, p.n)))}
                            </td>
                          )}
                          <td className="text-right py-0.5 pr-2 text-zinc-400">{fmtMs(p.ms)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default ComplexityPanel;
