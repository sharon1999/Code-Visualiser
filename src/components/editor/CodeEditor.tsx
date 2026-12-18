import React from 'react';
import Editor from '@monaco-editor/react';
import { useAppSelector, useAppDispatch } from '../../hooks/storeHooks';
import { setCode } from '../../store/editorSlice';
import { useEditorDebugger } from '../../debugger/useEditorDebugger';

const CodeEditor: React.FC = () => {
  const dispatch = useAppDispatch();
  const { code, language } = useAppSelector((state) => state.editor);
  // Current line, inline values, hovers and breakpoints during playback.
  const { handleMount, isStale } = useEditorDebugger();

  const handleEditorChange = (value: string | undefined) => {
    if (value !== undefined) {
      dispatch(setCode(value));
    }
  };

  return (
    <div className="relative w-full h-full">
      {isStale && (
        <div
          role="status"
          className="absolute top-2 right-4 z-10 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-300 pointer-events-none"
        >
          Code changed: press Run to debug the new version
        </div>
      )}
      <Editor
        height="100%"
        language={language}
        theme="vs-dark"
        value={code}
        onChange={handleEditorChange}
        onMount={handleMount}
        options={{
          minimap: { enabled: false },
          glyphMargin: true, // breakpoint dots
          lineDecorationsWidth: 14, // room for the current-line arrow
          automaticLayout: true, // reflow when the visualization panel is resized
          fontSize: 14,
          wordWrap: 'on',
          scrollBeyondLastLine: false,
          padding: { top: 16, bottom: 16 },
          fontFamily: "'JetBrains Mono', 'Fira Code', Consolas, monospace",
          smoothScrolling: true,
          cursorBlinking: 'smooth',
          cursorSmoothCaretAnimation: 'on',
          formatOnPaste: true,
        }}
      />
    </div>
  );
};

export default CodeEditor;
