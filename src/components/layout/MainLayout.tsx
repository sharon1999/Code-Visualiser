import React from 'react';
import TopToolbar from './TopToolbar';
import Sidebar from './Sidebar';
import BottomPanel from './BottomPanel';
import ResizeHandle from './ResizeHandle';
import CodeEditor from '../editor/CodeEditor';
import PlaybackController from '../../playback/PlaybackController';
import { useResizablePanel } from '../../hooks/useResizablePanel';

// Test Cases panel is a placeholder for now; flip to true to bring it back.
const SHOW_TEST_CASES = false;

const MainLayout: React.FC = () => {
  // Left sidebar (Test Cases): handle on its right edge.
  const testCases = useResizablePanel({
    storageKey: 'test-cases-panel-width',
    axis: 'x',
    handleAt: 'end',
    defaultSize: 256,
    minSize: 180,
    maxSize: 480,
    minRemaining: 700, // editor + visualization panel
  });

  // Right sidebar (Visualizations): handle on its left edge.
  const viz = useResizablePanel({
    storageKey: 'viz-panel-width',
    axis: 'x',
    handleAt: 'start',
    defaultSize: 560,
    minSize: 320,
    minRemaining: 360, // keep the editor usable
  });

  // Bottom console: handle on its top edge.
  const console_ = useResizablePanel({
    storageKey: 'console-panel-height',
    axis: 'y',
    handleAt: 'start',
    defaultSize: 192,
    minSize: 80,
    minRemaining: 320, // toolbar + playback bar + some editor
  });

  const draggingX = testCases.isDragging || viz.isDragging;
  const draggingY = console_.isDragging;

  return (
    <div
      className={`h-screen w-screen flex flex-col bg-background text-foreground overflow-hidden ${
        draggingX ? 'cursor-col-resize select-none' : draggingY ? 'cursor-row-resize select-none' : ''
      }`}
    >
      <TopToolbar />

      <div className="flex-1 flex flex-col overflow-hidden">
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Left Sidebar — Test Cases (hidden for now) */}
          {SHOW_TEST_CASES && (
            <>
              <div className="flex-shrink-0 hidden md:block" style={{ width: testCases.size }}>
                <Sidebar title="Test Cases" side="left" />
              </div>
              <ResizeHandle
                axis="x"
                panel={testCases}
                label="Resize test cases panel"
                className="hidden md:block"
              />
            </>
          )}

          {/* Center Editor */}
          <div className="flex-1 min-w-0 flex flex-col bg-[#1e1e1e]">
            <CodeEditor />
          </div>

          {/* Right Sidebar — Visualization Engine */}
          <ResizeHandle
            axis="x"
            panel={viz}
            label="Resize visualization panel"
            className="hidden lg:block"
          />
          <div className="flex-shrink-0 hidden lg:block" style={{ width: viz.size }}>
            <Sidebar title="Visualizations" side="right" />
          </div>
        </div>

        {/* Playback Controller — sits between editor and console */}
        <PlaybackController />

        {/* Bottom Console Panel */}
        <ResizeHandle axis="y" panel={console_} label="Resize console panel" />
        <div className="flex-shrink-0" style={{ height: console_.size }}>
          <BottomPanel onRequestHeight={console_.ensureAtLeast} />
        </div>
      </div>
    </div>
  );
};

export default MainLayout;
