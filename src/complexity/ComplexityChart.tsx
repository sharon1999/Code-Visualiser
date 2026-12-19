/**
 * Steps-vs-n chart: measured points as dots, the best-fit curve as a line.
 *
 * Plain SVG, sized to its container.  Hovering anywhere over the plot snaps
 * a crosshair to the nearest measurement and shows its values.
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { predict, type ComplexityFit } from "./fit";
import type { MeasurePoint } from "./measureCore";
import { fmt, fmtMs, fmtTick } from "./format";

// Validated pair (dark mode, against the panel surface #09090b).
export const MEASURED_COLOR = "#338ced";
export const FIT_COLOR = "#e76624";
const SURFACE = "#09090b";
const GRID = "#27272a";
const AXIS = "#3f3f46";
const INK_SECONDARY = "#a1a1aa";

const MARGIN = { top: 10, right: 24, bottom: 30, left: 56 };

/** Round axis maximum and ticks from {1, 2, 5} × 10ᵏ steps (whole numbers). */
function niceTicks(max: number, count = 5): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = Math.max(max / count, 1);
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  const ticks: number[] = [];
  for (let v = 0; v < max + step * 0.999; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks;
}

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width: Math.floor(width), height: Math.floor(height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

interface Props {
  points: MeasurePoint[];
  fit: ComplexityFit | null;
}

const ComplexityChart: React.FC<Props> = ({ points, fit }) => {
  const [ref, { width, height }] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);

  const geom = useMemo(() => {
    if (width < 80 || height < 60 || points.length === 0) return null;
    const plotW = width - MARGIN.left - MARGIN.right;
    const plotH = height - MARGIN.top - MARGIN.bottom;
    const maxN = points[points.length - 1].n;
    const maxSteps = Math.max(...points.map((p) => p.steps), fit ? predict(fit.best, maxN) : 0, 1);
    const xTicks = niceTicks(maxN, Math.max(2, Math.floor(plotW / 90)));
    const yTicks = niceTicks(maxSteps, Math.max(2, Math.floor(plotH / 40)));
    const xMax = xTicks[xTicks.length - 1];
    const yMax = yTicks[yTicks.length - 1];
    const x = (n: number) => MARGIN.left + (n / xMax) * plotW;
    const y = (v: number) => MARGIN.top + plotH - (Math.max(0, Math.min(v, yMax)) / yMax) * plotH;

    let fitPath = "";
    if (fit) {
      const minN = points[0].n;
      const samples = 96;
      for (let i = 0; i <= samples; i++) {
        const n = minN + ((maxN - minN) * i) / samples;
        fitPath += `${i === 0 ? "M" : "L"}${x(n).toFixed(1)},${y(predict(fit.best, n)).toFixed(1)}`;
      }
    }
    return { plotW, plotH, x, y, xTicks, yTicks, xMax, yMax, fitPath };
  }, [width, height, points, fit]);

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    if (!geom) return;
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left + MARGIN.left;
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(geom.x(p.n) - px) < Math.abs(geom.x(points[best].n) - px)) best = i;
    });
    setHover(best);
  };

  const hp = hover !== null ? points[hover] : undefined;
  const summary = fit
    ? `Steps against input size n for ${points.length} measurements; best fit ${fit.best.model.label}.`
    : `Steps against input size n for ${points.length} measurements.`;

  return (
    <div ref={ref} className="relative w-full h-full min-h-[140px]" data-testid="complexity-chart">
      {geom && (
        <svg width={width} height={height} role="img" aria-label={summary} className="block">
          {/* Grid + y ticks */}
          {geom.yTicks.map((t) => (
            <g key={`y${t}`}>
              <line x1={MARGIN.left} x2={MARGIN.left + geom.plotW} y1={geom.y(t)} y2={geom.y(t)} stroke={t === 0 ? AXIS : GRID} strokeWidth={1} />
              <text x={MARGIN.left - 8} y={geom.y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={INK_SECONDARY} className="tabular-nums">
                {fmtTick(t, geom.yMax)}
              </text>
            </g>
          ))}
          {/* x ticks */}
          {geom.xTicks.map((t) => (
            <text key={`x${t}`} x={geom.x(t)} y={MARGIN.top + geom.plotH + 18} textAnchor="middle" fontSize={11} fill={INK_SECONDARY} className="tabular-nums">
              {fmtTick(t, geom.xMax)}
            </text>
          ))}
          {/* x-axis name, under the y labels */}
          <text x={MARGIN.left - 8} y={MARGIN.top + geom.plotH + 18} textAnchor="end" fontSize={11} fontStyle="italic" fill={INK_SECONDARY}>
            n
          </text>

          {/* Crosshair */}
          {hp && (
            <line x1={geom.x(hp.n)} x2={geom.x(hp.n)} y1={MARGIN.top} y2={MARGIN.top + geom.plotH} stroke={AXIS} strokeWidth={1} />
          )}

          {/* Best-fit curve under the dots */}
          {fit && (
            <path d={geom.fitPath} fill="none" stroke={FIT_COLOR} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" data-testid="fit-curve" />
          )}

          {/* Measured points */}
          {points.map((p, i) => (
            <circle
              key={p.n}
              cx={geom.x(p.n)}
              cy={geom.y(p.steps)}
              r={i === hover ? 6 : 4}
              fill={MEASURED_COLOR}
              stroke={SURFACE}
              strokeWidth={2}
              data-testid="measured-point"
            />
          ))}

          {/* Hover target: the whole plot */}
          <rect
            x={MARGIN.left}
            y={MARGIN.top}
            width={geom.plotW}
            height={geom.plotH}
            fill="transparent"
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
          />
        </svg>
      )}

      {geom && hp && (
        <div
          role="status"
          className="pointer-events-none absolute z-10 rounded-md border border-white/10 bg-zinc-900/95 px-2.5 py-1.5 text-xs shadow-lg"
          style={{
            left: Math.min(geom.x(hp.n) + 12, width - 170),
            top: Math.max(4, Math.min(geom.y(hp.steps) - 20, height - 84)),
          }}
        >
          <div className="font-semibold text-zinc-100 tabular-nums">n = {fmt(hp.n)}</div>
          <div className="flex items-center gap-1.5 text-zinc-300 tabular-nums">
            <span className="inline-block h-2 w-2 rounded-full" style={{ background: MEASURED_COLOR }} />
            {fmt(hp.steps)} steps
          </div>
          {fit && (
            <div className="flex items-center gap-1.5 text-zinc-300 tabular-nums">
              <span className="inline-block h-0.5 w-2.5 rounded" style={{ background: FIT_COLOR }} />
              fit ≈ {fmt(Math.max(0, predict(fit.best, hp.n)))}
            </div>
          )}
          <div className="text-zinc-400 tabular-nums">{fmtMs(hp.ms)}</div>
        </div>
      )}
    </div>
  );
};

export default ComplexityChart;
