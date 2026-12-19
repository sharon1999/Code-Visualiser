import React, { useEffect, useRef, useState } from 'react';
import { Gauge, Terminal, Trash2 } from 'lucide-react';
import ComplexityPanel from '../../complexity/ComplexityPanel';
import { useAppDispatch, useAppSelector } from '../../hooks/storeHooks';
import { clearConsoleLogs } from '../../store/editorSlice';
import type { ConsoleLogEntry } from '../../types';

// ─── Log level styles ─────────────────────────────────────────────────────────

const LEVEL_STYLES: Record<ConsoleLogEntry['level'], string> = {
  info:    'text-blue-400',
  success: 'text-green-400',
  error:   'text-red-400',
  warn:    'text-yellow-400',
};

const LEVEL_PREFIX: Record<ConsoleLogEntry['level'], string> = {
  info:    '●',
  success: '✔',
  error:   '✘',
  warn:    '⚠',
};

// ─── Component ────────────────────────────────────────────────────────────────

/** Height the Complexity tab needs for its chart. */
const COMPLEXITY_MIN_HEIGHT = 360;

type Tab = 'console' | 'complexity';

interface BottomPanelProps {
  /** Asks the layout to make the panel at least this tall. */
  onRequestHeight?: (px: number) => void;
}

const BottomPanel: React.FC<BottomPanelProps> = ({ onRequestHeight }) => {
  const dispatch = useAppDispatch();
  const [tab, setTab] = useState<Tab>('console');
  const consoleLogs = useAppSelector((state) => state.editor.consoleLogs);
  const scrollRef = useRef<HTMLDivElement>(null);

  /**
   * Auto-scroll to the latest log entry whenever the list grows.
   * Scrolls only the log container: `scrollIntoView` would also scroll every
   * scrollable ancestor (including the page), making the layout jump on Run.
   */
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [consoleLogs]);

  const handleClear = () => {
    dispatch(clearConsoleLogs());
  };

  return (
    <div className="h-full border-t border-border bg-card flex flex-col">
      {/* Header: tabs */}
      <div className="h-10 flex items-center justify-between px-2 border-b border-border bg-muted/30 flex-shrink-0">
        <div className="flex items-center h-full" role="tablist" aria-label="Bottom panel">
          {([
            ['console', 'Console', Terminal],
            ['complexity', 'Complexity', Gauge],
          ] as const).map(([id, label, Icon]) => (
            <button
              key={id}
              id={`tab-${id}`}
              role="tab"
              aria-selected={tab === id}
              aria-controls={`panel-${id}`}
              onClick={() => {
                setTab(id);
                if (id === 'complexity') onRequestHeight?.(COMPLEXITY_MIN_HEIGHT);
              }}
              className={`h-full flex items-center px-2.5 border-b-2 text-xs font-semibold uppercase tracking-wider transition-colors ${
                tab === id
                  ? 'border-sky-500 text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon size={14} className="mr-2" />
              {label}
              {id === 'console' && consoleLogs.length > 0 && (
                <span className="ml-2 font-normal normal-case tracking-normal">({consoleLogs.length})</span>
              )}
            </button>
          ))}
        </div>

        {tab === 'console' && (
          <button
            id="btn-clear-console"
            onClick={handleClear}
            aria-label="Clear console"
            className="p-1 mr-2 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
          >
            <Trash2 size={13} />
          </button>
        )}
      </div>

      {/* Log entries */}
      <div
        ref={scrollRef}
        id="panel-console"
        role="tabpanel"
        aria-labelledby="tab-console"
        hidden={tab !== 'console'}
        className="flex-1 p-3 overflow-y-auto font-mono text-xs space-y-1"
      >
        {consoleLogs.length === 0 ? (
          <p className="text-muted-foreground select-none">&gt; Ready…</p>
        ) : (
          consoleLogs.map((entry) => (
            <div
              key={entry.id}
              className={`flex items-start gap-2 ${LEVEL_STYLES[entry.level]}`}
            >
              <span className="flex-shrink-0 mt-px select-none">
                {LEVEL_PREFIX[entry.level]}
              </span>
              <span className="break-all leading-relaxed">{entry.message}</span>
            </div>
          ))
        )}
      </div>

      {/* Kept mounted so a measurement survives switching tabs */}
      <div
        id="panel-complexity"
        role="tabpanel"
        aria-labelledby="tab-complexity"
        hidden={tab !== 'complexity'}
        className="flex-1 min-h-0"
      >
        <ComplexityPanel />
      </div>
    </div>
  );
};

export default BottomPanel;
