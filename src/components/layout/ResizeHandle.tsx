import React from 'react';
import type { ResizeAxis, useResizablePanel } from '../../hooks/useResizablePanel';

interface ResizeHandleProps {
  /** Direction the handle moves in: "x" = vertical bar, "y" = horizontal bar. */
  axis: ResizeAxis;
  panel: ReturnType<typeof useResizablePanel>;
  label: string;
  className?: string;
}

/**
 * Draggable divider between two panels. Pair with `useResizablePanel`.
 * Drag to resize, double-click to reset, or focus it and use the arrow keys.
 */
const ResizeHandle: React.FC<ResizeHandleProps> = ({ axis, panel, label, className = '' }) => {
  const isX = axis === 'x';
  return (
    <div
      role="separator"
      // A vertical bar separates side-by-side panels (and vice versa).
      aria-orientation={isX ? 'vertical' : 'horizontal'}
      aria-label={label}
      aria-valuenow={panel.size}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      {...panel.handleProps}
      className={`group relative flex-shrink-0 touch-none outline-none transition-colors ${
        isX ? 'w-1.5 cursor-col-resize' : 'h-1.5 cursor-row-resize'
      } ${
        panel.isDragging
          ? 'bg-teal-500/60'
          : 'bg-slate-800 hover:bg-teal-500/40 focus-visible:bg-teal-500/40'
      } ${className}`}
    >
      {/* Grip dots */}
      <div
        className={`absolute inset-0 flex items-center justify-center gap-1 pointer-events-none ${
          isX ? 'flex-col' : 'flex-row'
        }`}
      >
        {[0, 1, 2].map((i) => (
          <span key={i} className="w-0.5 h-0.5 rounded-full bg-slate-500 group-hover:bg-teal-300" />
        ))}
      </div>
    </div>
  );
};

export default ResizeHandle;
