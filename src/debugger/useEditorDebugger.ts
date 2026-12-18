/**
 * useEditorDebugger
 *
 * Turns the Monaco editor into a step debugger view of the current snapshot:
 *
 *   - Current line    amber highlight + arrow, scrolled into view each step.
 *   - Inline values   `name = value` after each line of the executing function;
 *                     values that changed this step are highlighted.
 *                     Can be switched off from the toolbar.
 *   - Hover           hover a variable to see its full value and type.
 *   - Breakpoints     click left of a line number to toggle a red dot;
 *                     Play pauses when it reaches that line.
 *
 * The debug view only shows while the editor holds exactly the code that was
 * run (`lastRunCode`); after an edit it hides until the next Run, so values
 * are never drawn against lines they don't belong to.  Breakpoints are kept
 * through edits and move with their lines.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Monaco, OnMount } from "@monaco-editor/react";
import type { editor as MonacoEditor, IDisposable, Position } from "monaco-editor";
import { useAppDispatch, useAppSelector } from "../hooks/storeHooks";
import {
  selectBreakpoints,
  selectCurrentSnapshot,
  selectPreviousSnapshot,
} from "../store/playback/selectors";
import { setBreakpoints, toggleBreakpoint } from "../store/playback/actions";
import {
  buildCodeIndex,
  computeInlineValues,
  describeType,
  formatValue,
  HOVER_FORMAT,
} from "./inlineValues";

type Editor = MonacoEditor.IStandaloneCodeEditor;
type Collection = MonacoEditor.IEditorDecorationsCollection;

export interface EditorDebugger {
  /** Pass to `<Editor onMount>`. */
  handleMount: OnMount;
  /** Snapshots are loaded but the code was edited since the run. */
  isStale: boolean;
}

export function useEditorDebugger(): EditorDebugger {
  const dispatch = useAppDispatch();
  const code = useAppSelector((s) => s.editor.code);
  const lastRunCode = useAppSelector((s) => s.editor.lastRunCode);
  const snapshot = useAppSelector(selectCurrentSnapshot);
  const previous = useAppSelector(selectPreviousSnapshot);
  const breakpoints = useAppSelector(selectBreakpoints);
  const showInlineValues = useAppSelector((s) => s.editor.showInlineValues);

  const [editor, setEditor] = useState<Editor | null>(null);
  // Bumped when the editor is resized, so label widths are recomputed.
  const [layoutVersion, setLayoutVersion] = useState(0);
  const monacoRef = useRef<Monaco | null>(null);

  const active = snapshot !== undefined && lastRunCode === code;
  const isStale = snapshot !== undefined && lastRunCode !== code;

  // Parse once per run, not per step.
  const index = useMemo(() => (active ? buildCodeIndex(code) : null), [active, code]);

  // Latest values for Monaco callbacks registered once at mount.
  const live = useRef({ active, snapshot, previous, breakpoints });
  useEffect(() => {
    live.current = { active, snapshot, previous, breakpoints };
  });

  const handleMount = useCallback<OnMount>((ed, monaco) => {
    monacoRef.current = monaco;
    setEditor(ed);
  }, []);

  // ── Current line + inline values ────────────────────────────────────────
  const stepDecorations = useRef<Collection | null>(null);
  useEffect(() => {
    const monaco = monacoRef.current;
    const model = editor?.getModel();
    if (!editor || !monaco || !model) return;
    stepDecorations.current ??= editor.createDecorationsCollection();

    if (!active || !snapshot) {
      stepDecorations.current.clear();
      return;
    }

    const lineCount = model.getLineCount();
    const decorations: MonacoEditor.IModelDeltaDecoration[] = [];
    const line = snapshot.line;

    if (line >= 1 && line <= lineCount) {
      decorations.push({
        range: new monaco.Range(line, 1, line, 1),
        options: {
          isWholeLine: true,
          className: "dbg-current-line",
          linesDecorationsClassName: "dbg-current-arrow",
          overviewRuler: { color: "#facc15", position: monaco.editor.OverviewRulerLane.Full },
        },
      });
    }

    if (index && showInlineValues) {
      // Keep labels on one visual row: budget = columns left after the code.
      const { contentWidth, verticalScrollbarWidth } = editor.getLayoutInfo();
      const charWidth = editor.getOption(monaco.editor.EditorOption.fontInfo).typicalHalfwidthCharacterWidth || 8;
      const columns = Math.floor((contentWidth - verticalScrollbarWidth) / charWidth);
      const budget = (l: number) => Math.max(12, columns - model.getLineLength(l) - 8);
      for (const { line: l, parts, truncated } of computeInlineValues(index, snapshot, previous, undefined, budget)) {
        if (l > lineCount) continue;
        const col = model.getLineMaxColumn(l);
        const labels = truncated ? [...parts, { name: "", text: "…", changed: false }] : parts;
        labels.forEach((part, i) => {
          decorations.push({
            range: new monaco.Range(l, col, l, col),
            options: {
              showIfCollapsed: true,
              after: {
                content: `${i === 0 ? "    " : ",  "}${part.name ? `${part.name} = ` : ""}${part.text}`,
                inlineClassName: part.changed ? "dbg-inline dbg-inline-changed" : "dbg-inline",
                cursorStops: monaco.editor.InjectedTextCursorStops.None,
              },
            },
          });
        });
      }
    }

    stepDecorations.current.set(decorations);
    if (line >= 1 && line <= lineCount) {
      editor.revealLineInCenterIfOutsideViewport(line, monaco.editor.ScrollType.Smooth);
    }
  }, [editor, active, snapshot, previous, index, showInlineValues, layoutVersion]);

  // ── Breakpoint dots ─────────────────────────────────────────────────────
  const bpDecorations = useRef<Collection | null>(null);
  useEffect(() => {
    const monaco = monacoRef.current;
    const model = editor?.getModel();
    if (!editor || !monaco || !model) return;
    bpDecorations.current ??= editor.createDecorationsCollection();
    const lineCount = model.getLineCount();
    bpDecorations.current.set(
      breakpoints
        .filter((l) => l <= lineCount)
        .map((l) => ({
          range: new monaco.Range(l, 1, l, 1),
          options: {
            glyphMarginClassName: "dbg-breakpoint",
            glyphMarginHoverMessage: { value: "Breakpoint: Play pauses when it reaches this line. Click to remove." },
            stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
            overviewRuler: { color: "#ef4444", position: monaco.editor.OverviewRulerLane.Left },
          },
        })),
    );
  }, [editor, breakpoints]);

  // ── Mouse, edit tracking and hover (registered once per editor) ─────────
  useEffect(() => {
    const monaco = monacoRef.current;
    const model = editor?.getModel();
    if (!editor || !monaco || !model) return;

    const { MouseTargetType } = monaco.editor;
    // Only the dot column: the strip beside it also holds Monaco's fold arrows.
    const isGutter = (t: MonacoEditor.IMouseTarget) => t.type === MouseTargetType.GUTTER_GLYPH_MARGIN;

    // Faint dot under the pointer, showing where a click would add a breakpoint.
    const hint = editor.createDecorationsCollection();
    const showHint = (line: number | null) => {
      if (line === null || live.current.breakpoints.includes(line)) {
        hint.clear();
        return;
      }
      hint.set([{ range: new monaco.Range(line, 1, line, 1), options: { glyphMarginClassName: "dbg-breakpoint-hint" } }]);
    };

    const disposables: IDisposable[] = [
      editor.onMouseDown((e) => {
        if (!isGutter(e.target) || !e.target.position) return;
        const line = e.target.position.lineNumber;
        dispatch(toggleBreakpoint(line));
        hint.clear();
      }),
      editor.onMouseMove((e) => showHint(isGutter(e.target) ? e.target.position?.lineNumber ?? null : null)),
      editor.onMouseLeave(() => showHint(null)),
      editor.onDidLayoutChange(() => setLayoutVersion((v) => v + 1)),

      // Breakpoint decorations move with their lines as text is edited;
      // copy the new positions back into the store.
      model.onDidChangeContent(() => {
        const ranges = bpDecorations.current?.getRanges() ?? [];
        const lines = [...new Set(ranges.map((r) => r.startLineNumber))].sort((a, b) => a - b);
        const current = live.current.breakpoints;
        if (lines.length !== current.length || lines.some((l, i) => l !== current[i])) {
          dispatch(setBreakpoints(lines));
        }
      }),

      monaco.languages.registerHoverProvider("javascript", {
        provideHover(hoverModel: MonacoEditor.ITextModel, position: Position) {
          const { active: isActive, snapshot: snap, previous: prev } = live.current;
          if (hoverModel !== model || !isActive || !snap) return null;
          const word = hoverModel.getWordAtPosition(position);
          if (!word || !Object.hasOwn(snap.variables, word.word)) return null;
          // `curr.next`: the property, not a variable named `next`.
          const before = hoverModel.getValueInRange(
            new monaco.Range(position.lineNumber, Math.max(1, word.startColumn - 1), position.lineNumber, word.startColumn),
          );
          if (before === ".") return null;

          const value = snap.variables[word.word];
          const text = formatValue(value, snap.heap, HOVER_FORMAT);
          const changed =
            prev !== undefined &&
            (!Object.hasOwn(prev.variables, word.word) ||
              formatValue(prev.variables[word.word], prev.heap, HOVER_FORMAT) !== text);
          return {
            range: new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn),
            contents: [
              { value: `**${word.word}**  ·  \`${describeType(value, snap.heap)}\`${changed ? "  ·  _changed this step_" : ""}` },
              { value: "```javascript\n" + text + "\n```" },
            ],
          };
        },
      }),
    ];

    return () => {
      disposables.forEach((d) => d.dispose());
      hint.clear();
    };
  }, [editor, dispatch]);

  return { handleMount, isStale };
}
