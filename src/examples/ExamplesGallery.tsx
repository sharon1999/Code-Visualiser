/**
 * Examples gallery
 *
 * A dialog listing the standard algorithms in `catalog.ts`. Picking one loads
 * its code into the editor and runs it straight away.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Search, X } from 'lucide-react';
import {
  EXAMPLE_CATEGORIES,
  searchExamples,
  type Example,
  type ExampleCategory,
} from './catalog';

interface ExamplesGalleryProps {
  open: boolean;
  onClose: () => void;
  onPick: (example: Example) => void;
}

type Filter = ExampleCategory | 'All';

const ExamplesGallery: React.FC<ExamplesGalleryProps> = ({ open, onClose, onPick }) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('All');
  const searchRef = useRef<HTMLInputElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  // Focus the search box on open; give focus back to the opener on close.
  useEffect(() => {
    if (open) {
      setQuery(''); // start each visit with a fresh search; the category is kept
      returnFocusRef.current = document.activeElement as HTMLElement | null;
      requestAnimationFrame(() => searchRef.current?.focus());
    } else {
      returnFocusRef.current?.focus?.();
    }
  }, [open]);

  const matches = useMemo(() => searchExamples(query), [query]);
  const visible = useMemo(
    () => (filter === 'All' ? matches : matches.filter((e) => e.category === filter)),
    [matches, filter],
  );
  const groups = useMemo(
    () =>
      EXAMPLE_CATEGORIES.map((c) => ({ category: c, items: visible.filter((e) => e.category === c) })).filter(
        (g) => g.items.length > 0,
      ),
    [visible],
  );

  const countFor = (f: Filter) =>
    f === 'All' ? matches.length : matches.filter((e) => e.category === f).length;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Keep arrow keys and Space away from the global playback shortcuts.
    e.stopPropagation();
    if (e.key === 'Escape') onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          onKeyDown={handleKeyDown}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="examples-title"
            id="examples-dialog"
            className="flex flex-col w-full max-w-5xl h-[min(44rem,85vh)] rounded-xl border border-border bg-card shadow-2xl overflow-hidden"
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
          >
            {/* Header */}
            <div className="flex items-center gap-4 px-5 py-3.5 border-b border-border">
              <div className="shrink-0">
                <h2 id="examples-title" className="text-sm font-semibold text-foreground">
                  Examples
                </h2>
                <p className="text-xs text-muted-foreground">Pick an algorithm to load and run it.</p>
              </div>
              <label className="relative flex-1 max-w-sm ml-auto">
                <span className="sr-only">Search examples</span>
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  ref={searchRef}
                  id="examples-search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search: sort, stack, graph…"
                  className="w-full rounded-md border border-border bg-background pl-8 pr-3 py-1.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-teal-500/60"
                />
              </label>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close examples"
                className="p-1.5 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex flex-1 min-h-0">
              {/* Category filter */}
              <nav aria-label="Categories" className="w-56 shrink-0 border-r border-border p-2 overflow-y-auto">
                {(['All', ...EXAMPLE_CATEGORIES] as Filter[]).map((f) => {
                  const active = filter === f;
                  const count = countFor(f);
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setFilter(f)}
                      aria-current={active ? 'true' : undefined}
                      className={`w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-md text-sm text-left transition-colors ${
                        active
                          ? 'bg-teal-500/15 text-teal-300'
                          : count === 0
                            ? 'text-muted-foreground/50 hover:bg-muted'
                            : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                      }`}
                    >
                      <span>{f}</span>
                      <span className="text-xs tabular-nums opacity-70">{count}</span>
                    </button>
                  );
                })}
              </nav>

              {/* Cards */}
              <div className="flex-1 overflow-y-auto p-4" data-testid="examples-list">
                {groups.length === 0 && (
                  <p className="text-sm text-muted-foreground px-1 py-8 text-center">
                    No examples match “{query}”.
                  </p>
                )}
                {groups.map((g) => (
                  <section key={g.category} className="mb-5 last:mb-0">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2 px-1">
                      {g.category}
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {g.items.map((ex) => (
                        <button
                          key={ex.id}
                          type="button"
                          data-example={ex.id}
                          onClick={() => onPick(ex)}
                          className="group text-left rounded-lg border border-border bg-background/40 p-3 hover:border-teal-500/50 hover:bg-teal-500/5 focus:outline-none focus-visible:ring-1 focus-visible:ring-teal-500/70 transition-colors"
                        >
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="text-sm font-medium text-foreground group-hover:text-teal-200">
                              {ex.title}
                            </span>
                            <span
                              className="shrink-0 font-mono text-[11px] text-amber-300/90"
                              title={`Time ${ex.time} · extra space ${ex.space}`}
                            >
                              {ex.time}
                            </span>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{ex.description}</p>
                          <div className="mt-2 flex flex-wrap gap-1">
                            {ex.shows.map((s) => (
                              <span
                                key={s}
                                className="rounded px-1.5 py-0.5 text-[10px] uppercase tracking-wide bg-muted text-muted-foreground"
                              >
                                {s}
                              </span>
                            ))}
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default ExamplesGallery;
