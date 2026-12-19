/**
 * Curve fitting for measured complexity.
 *
 * Given (n, steps) points, fits `steps ≈ a·f(n) + b` for each growth model
 * (O(1) … O(2ⁿ)) by weighted least squares and ranks the models by how well
 * they fit.  Weights are 1/steps², so the score is a relative error, and the
 * constant `b` soaks up fixed overhead.
 *
 * Big-O is about large inputs, so only the larger half of the measurements is
 * fitted: at small n, fixed overhead and lower-order terms hide the shape.
 * The exponential model fits its own base (recursive Fibonacci grows about
 * 1.62× per step, not exactly 2×) and is labelled O(2ⁿ) as the family.
 */

export type ModelId = "1" | "log n" | "n" | "n log n" | "n²" | "n³" | "2ⁿ";

export interface ComplexityModel {
  id: ModelId;
  /** Display label, e.g. "O(n log n)". */
  label: string;
  f: (n: number) => number;
}

/** Ordered simplest → most complex; ties go to the simpler model. */
export const MODELS: readonly ComplexityModel[] = [
  { id: "1", label: "O(1)", f: () => 1 },
  { id: "log n", label: "O(log n)", f: (n) => Math.log2(Math.max(n, 1)) },
  { id: "n", label: "O(n)", f: (n) => n },
  { id: "n log n", label: "O(n log n)", f: (n) => n * Math.log2(Math.max(n, 1)) },
  { id: "n²", label: "O(n²)", f: (n) => n * n },
  { id: "n³", label: "O(n³)", f: (n) => n * n * n },
  { id: "2ⁿ", label: "O(2ⁿ)", f: (n) => 2 ** n },
];

export interface DataPoint {
  n: number;
  steps: number;
}

export interface ModelFit {
  model: ComplexityModel;
  a: number;
  b: number;
  /** Weighted RMS relative error (0 = perfect, 0.1 ≈ 10% off). */
  score: number;
  /** Exponential model only: the fitted growth per +1 in n. */
  base?: number;
}

export type FitConfidence = "clear" | "likely" | "close";

export interface ComplexityFit {
  best: ModelFit;
  /** The next-best different model, if any. */
  runnerUp: ModelFit | null;
  confidence: FitConfidence;
  /** Every valid fit, best first. */
  ranked: ModelFit[];
}

/** Fewer points than this can't separate the models. */
export const MIN_POINTS = 5;

/** A simpler model this close to the best score wins the tie. */
const SIMPLER_TOLERANCE = 0.01;

/** 2ⁿ is only considered while inputs stay small enough to make sense. */
const MAX_N_FOR_EXPONENTIAL = 64;

const curve = (fit: Pick<ModelFit, "model" | "base">) =>
  fit.base !== undefined ? (n: number) => fit.base! ** n : fit.model.f;

export function predict(fit: ModelFit, n: number): number {
  return fit.a * curve(fit)(n) + fit.b;
}

/** Growth per +1 in n from a straight-line fit of ln(steps) against n. */
function exponentialBase(points: DataPoint[]): number | null {
  const pts = points.filter((p) => p.steps >= 1);
  if (pts.length < 3) return null;
  const mx = pts.reduce((s, p) => s + p.n, 0) / pts.length;
  const my = pts.reduce((s, p) => s + Math.log(p.steps), 0) / pts.length;
  let sxy = 0, sxx = 0;
  for (const p of pts) {
    sxy += (p.n - mx) * (Math.log(p.steps) - my);
    sxx += (p.n - mx) ** 2;
  }
  const base = Math.exp(sxy / sxx);
  return sxx > 0 && base > 1.05 ? base : null;
}

function fitModel(model: ComplexityModel, points: DataPoint[]): ModelFit | null {
  let base: number | undefined;
  if (model.id === "2ⁿ") {
    base = exponentialBase(points) ?? undefined;
    if (base === undefined) return null;
  }
  const f = curve({ model, base });
  let sw = 0, sf = 0, sy = 0, sff = 0, sfy = 0;
  const fs = points.map((p) => f(p.n));
  if (fs.some((v) => !Number.isFinite(v))) return null;

  points.forEach((p, i) => {
    const w = 1 / Math.max(p.steps, 1) ** 2;
    const f = fs[i];
    sw += w; sf += w * f; sy += w * p.steps; sff += w * f * f; sfy += w * f * p.steps;
  });

  let a = 0;
  let b: number;
  if (model.id === "1") {
    b = sy / sw;
  } else {
    const det = sw * sff - sf * sf;
    if (!(Math.abs(det) > 1e-12 * sw * sff)) return null; // f doesn't vary
    a = (sw * sfy - sf * sy) / det;
    b = (sy - a * sf) / sw;
    if (!(a > 0)) return null; // a shrinking curve isn't this model
  }

  let err = 0;
  points.forEach((p, i) => {
    const r = (p.steps - (a * fs[i] + b)) / Math.max(p.steps, 1);
    err += r * r;
  });
  return { model, a, b, score: Math.sqrt(err / points.length), base };
}

export function fitComplexity(points: DataPoint[]): ComplexityFit | null {
  const valid = points
    .filter((p) => p.n >= 1 && Number.isFinite(p.steps))
    .sort((x, y) => x.n - y.n);
  if (valid.length < MIN_POINTS) return null;
  // The larger half of the inputs (at least MIN_POINTS of them).
  const usable = valid.slice(-Math.max(MIN_POINTS, Math.ceil(valid.length / 2)));
  const maxN = usable[usable.length - 1].n;

  const fits = MODELS.filter((m) => m.id !== "2ⁿ" || maxN <= MAX_N_FOR_EXPONENTIAL)
    .map((m) => fitModel(m, usable))
    .filter((f): f is ModelFit => f !== null);
  if (fits.length === 0) return null;

  const ranked = [...fits].sort((x, y) => x.score - y.score);
  // Prefer the simplest model that is about as good as the best one.
  const order = (f: ModelFit) => MODELS.indexOf(f.model);
  const best = fits
    .filter((f) => f.score <= ranked[0].score + SIMPLER_TOLERANCE)
    .sort((x, y) => order(x) - order(y))[0];
  const rest = ranked.filter((f) => f !== best);
  const runnerUp = rest[0] ?? null;

  let confidence: FitConfidence = "clear";
  if (runnerUp) {
    const gap = runnerUp.score - best.score;
    confidence = gap >= 0.05 ? "clear" : gap >= 0.015 ? "likely" : "close";
  }
  return { best, runnerUp, confidence, ranked: [best, ...rest] };
}

/**
 * Picks two measurements about a doubling apart (the last one and the one
 * closest to half its size) to say how much the work grew.
 */
export function growthOnDoubling(
  points: DataPoint[],
): { fromN: number; toN: number; sizeFactor: number; stepFactor: number } | null {
  if (points.length < 2) return null;
  const last = points[points.length - 1];
  let bestPoint: DataPoint | null = null;
  let bestDist = Infinity;
  for (const p of points.slice(0, -1)) {
    if (p.steps <= 0 || p.n <= 0) continue;
    const dist = Math.abs(Math.log2(last.n / p.n) - 1);
    if (dist < bestDist) { bestDist = dist; bestPoint = p; }
  }
  if (!bestPoint || bestDist > 0.5) return null;
  return {
    fromN: bestPoint.n,
    toN: last.n,
    sizeFactor: last.n / bestPoint.n,
    stepFactor: last.steps / bestPoint.steps,
  };
}
