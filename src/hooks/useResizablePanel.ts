/**
 * useResizablePanel
 *
 * Size state + drag handling for a panel resized by a handle on one of its
 * edges. Works horizontally (width) or vertically (height).
 *
 * `handleAt` says which edge of the panel the handle sits on:
 * - "start" — left edge (axis x) or top edge (axis y). Dragging the handle
 *   left / up makes the panel bigger. Use for right sidebars and bottom panels.
 * - "end"   — right edge (axis x) or bottom edge (axis y). Dragging right /
 *   down makes it bigger. Use for left sidebars.
 *
 * - Size is clamped to [minSize, min(maxSize, viewport − minRemaining)] so the
 *   neighbouring area (the editor) never collapses.
 * - The chosen size persists in localStorage under `storageKey`.
 * - Pointer capture keeps the drag alive when the cursor leaves the handle
 *   or passes over the Monaco editor.
 */

import { useCallback, useEffect, useRef, useState } from "react";

export type ResizeAxis = "x" | "y";

interface Options {
  storageKey: string;
  axis?: ResizeAxis;
  handleAt?: "start" | "end";
  defaultSize: number;
  minSize: number;
  maxSize?: number;
  /** Minimum space left along the axis for everything else. */
  minRemaining: number;
}

export function useResizablePanel({
  storageKey,
  axis = "x",
  handleAt = "start",
  defaultSize,
  minSize,
  maxSize = Infinity,
  minRemaining,
}: Options) {
  // Moving the handle by +d px changes the size by sign·d.
  const sign = handleAt === "start" ? -1 : 1;

  const clamp = useCallback(
    (size: number) => {
      const viewport = axis === "x" ? window.innerWidth : window.innerHeight;
      const max = Math.max(minSize, Math.min(maxSize, viewport - minRemaining));
      return Math.round(Math.min(Math.max(size, minSize), max));
    },
    [axis, minSize, maxSize, minRemaining],
  );

  const [size, setSize] = useState(() => {
    const saved = Number(localStorage.getItem(storageKey));
    return clamp(Number.isFinite(saved) && saved > 0 ? saved : defaultSize);
  });
  const [isDragging, setIsDragging] = useState(false);
  const drag = useRef<{ start: number; startSize: number } | null>(null);

  // Persist the size once a drag settles (and on keyboard / reset changes).
  useEffect(() => {
    if (!isDragging) localStorage.setItem(storageKey, String(size));
  }, [size, isDragging, storageKey]);

  // Re-clamp when the window shrinks.
  useEffect(() => {
    const onResize = () => setSize((s) => clamp(s));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [clamp]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { start: axis === "x" ? e.clientX : e.clientY, startSize: size };
      setIsDragging(true);
    },
    [axis, size],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (!drag.current) return;
      const delta = (axis === "x" ? e.clientX : e.clientY) - drag.current.start;
      setSize(clamp(drag.current.startSize + sign * delta));
    },
    [axis, clamp, sign],
  );

  const endDrag = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (!drag.current) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    drag.current = null;
    setIsDragging(false);
  }, []);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLElement>) => {
      const step = e.shiftKey ? 64 : 16;
      const [back, forward] =
        axis === "x" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
      // Arrow keys move the handle; the size follows the same rule as a drag.
      let delta = 0;
      if (e.key === back) delta = -step;
      else if (e.key === forward) delta = step;
      else return;
      e.preventDefault();
      setSize((s) => clamp(s + sign * delta));
    },
    [axis, clamp, sign],
  );

  const reset = useCallback(() => setSize(clamp(defaultSize)), [clamp, defaultSize]);

  /** Grows the panel to at least `min` (as far as the window allows). */
  const ensureAtLeast = useCallback(
    (min: number) => setSize((s) => clamp(Math.max(s, min))),
    [clamp],
  );

  return {
    size,
    isDragging,
    ensureAtLeast,
    handleProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
      onKeyDown,
      onDoubleClick: reset,
    },
  };
}
