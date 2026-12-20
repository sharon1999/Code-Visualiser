import React, { useEffect, useState } from 'react';
import { Play, StepForward, RotateCcw, Eye, EyeOff, LibraryBig } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '../../hooks/storeHooks';
import {
  DEFAULT_CODE,
  INLINE_VALUES_STORAGE_KEY,
  resetCode,
  setCode,
  setShowInlineValues,
} from '../../store/editorSlice';
import ExamplesGallery from '../../examples/ExamplesGallery';
import { EXAMPLES, type Example } from '../../examples/catalog';
import { useRunCode } from '../../hooks/useRunCode';
import { usePlayback } from '../../hooks/usePlayback';

const TopToolbar: React.FC = () => {
  const dispatch = useAppDispatch();
  const { runCode, isRunning } = useRunCode();
  const { initialized, next, isAtEnd } = usePlayback();
  const showInlineValues = useAppSelector((s) => s.editor.showInlineValues);
  const code = useAppSelector((s) => s.editor.code);
  const [examplesOpen, setExamplesOpen] = useState(false);

  // Remember the choice between visits.
  useEffect(() => {
    try {
      localStorage.setItem(INLINE_VALUES_STORAGE_KEY, String(showInlineValues));
    } catch {
      /* storage unavailable: keep the choice for this visit only */
    }
  }, [showInlineValues]);

  const handleReset = () => {
    dispatch(resetCode());
  };

  /** Loads an example into the editor and runs it. */
  const handlePickExample = (example: Example) => {
    const isOwnCode =
      code.trim() !== '' && code !== DEFAULT_CODE && !EXAMPLES.some((e) => e.code === code);
    if (isOwnCode && !window.confirm('Replace the code in the editor with this example?')) return;
    setExamplesOpen(false);
    dispatch(setCode(example.code));
    void runCode(example.code);
  };

  return (
    <div className="h-12 border-b border-border bg-card flex items-center px-4 justify-between">
      <div className="flex items-center space-x-4">
        <h1 className="text-sm font-semibold text-foreground tracking-wide">Code Visualiser</h1>
        <button
          id="btn-examples"
          type="button"
          onClick={() => setExamplesOpen(true)}
          aria-haspopup="dialog"
          className="flex items-center px-3 py-1.5 rounded-md text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
        >
          <LibraryBig size={16} className="mr-1.5" />
          Examples
        </button>
      </div>

      <div className="flex items-center space-x-2">
        {/* Run — triggers the full transform → execute → record pipeline */}
        <button
          id="btn-run"
          onClick={() => void runCode()}
          disabled={isRunning}
          className={`flex items-center justify-center min-w-[6.5rem] px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
            isRunning
              ? 'bg-muted text-muted-foreground cursor-not-allowed'
              : 'bg-green-600/20 text-green-500 hover:bg-green-600/30'
          }`}
        >
          <Play size={16} className="mr-1.5" />
          {isRunning ? 'Running…' : 'Run'}
        </button>

        {/* Step — advances playback one snapshot forward */}
        <button
          id="btn-step"
          onClick={next}
          disabled={!initialized || isAtEnd}
          className={`flex items-center px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
            !initialized || isAtEnd
              ? 'bg-muted text-muted-foreground cursor-not-allowed'
              : 'bg-blue-600/20 text-blue-500 hover:bg-blue-600/30'
          }`}
        >
          <StepForward size={16} className="mr-1.5" />
          Step
        </button>

        <div className="w-px h-5 bg-border mx-1" />

        {/* Reset — clears code, playback, and console */}
        <button
          id="btn-reset"
          onClick={handleReset}
          className="flex items-center px-3 py-1.5 rounded-md text-sm font-medium text-destructive hover:bg-destructive/10 transition-colors"
        >
          <RotateCcw size={16} className="mr-1.5" />
          Reset
        </button>
      </div>

      <div className="flex items-center space-x-2">
        {/* Inline values — show/hide the `name = value` labels in the editor */}
        <button
          id="btn-inline-values"
          type="button"
          role="switch"
          aria-checked={showInlineValues}
          onClick={() => dispatch(setShowInlineValues(!showInlineValues))}
          title={showInlineValues ? 'Hide values next to the code' : 'Show values next to the code'}
          className={`flex items-center px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
            showInlineValues
              ? 'bg-teal-500/15 text-teal-300 hover:bg-teal-500/25'
              : 'text-muted-foreground hover:bg-muted'
          }`}
        >
          {showInlineValues ? <Eye size={16} className="mr-1.5" /> : <EyeOff size={16} className="mr-1.5" />}
          Inline values
        </button>
      </div>
      <ExamplesGallery
        open={examplesOpen}
        onClose={() => setExamplesOpen(false)}
        onPick={handlePickExample}
      />
    </div>
  );
};

export default TopToolbar;
