import { type ReactNode } from 'react';
import { useDefaultLayout, type LayoutStorage } from 'react-resizable-panels';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup, cn } from '@/shared/ui';
import { Canvas } from './canvas/Canvas';
import { Inspector } from './inspector/Inspector';
import { Palette } from './palette/Palette';

// The editor's palette, canvas, inspector and results dock. On a wide screen the user drags the
// borders between them; the sizes are remembered per browser, separately for each combination of
// open panels. Narrow screens keep the overlay drawers, which have no room to resize.

/** Panel sizes are a convenience: storage may be unavailable (private windows, blocked site data). */
const layoutStorage: LayoutStorage = {
  getItem: (key) => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem: (key, value) => {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Keep the current sizes for this visit only.
    }
  },
};

/** Pixel limits; the canvas always keeps room to work in. */
export const PANEL_SIZES = {
  palette: { defaultSize: 256, minSize: 200, maxSize: 480 },
  inspector: { defaultSize: 320, minSize: 260, maxSize: 560 },
  canvas: { minSize: 320 },
  dock: { defaultSize: 296, minSize: 140, maxSize: '75%' },
  main: { minSize: 160 },
} as const;

interface EditorPanelsProps {
  narrow: boolean;
  showPalette: boolean;
  showInspector: boolean;
  dockOpen: boolean;
  /** Renders the results dock; `fill` is true when it sits in a resizable panel. */
  dock: (fill: boolean) => ReactNode;
}

export function EditorPanels({
  narrow,
  showPalette,
  showInspector,
  dockOpen,
  dock,
}: EditorPanelsProps) {
  if (narrow) {
    return (
      <>
        <div className="relative flex min-h-0 flex-1">
          {showPalette && (
            <div
              data-tour="palette"
              className="absolute inset-y-0 left-0 z-20 flex w-72 flex-col border-r border-line bg-surface shadow-panel motion-safe:animate-[fade-up_150ms_ease-out]"
            >
              <Palette />
            </div>
          )}
          <main className="relative min-w-0 flex-1" aria-label="Design canvas">
            <Canvas />
          </main>
          {showInspector && (
            <div
              data-tour="inspector"
              className="absolute inset-y-0 right-0 z-20 flex w-[min(88vw,340px)] flex-col border-l border-line bg-surface shadow-panel motion-safe:animate-[fade-up_150ms_ease-out]"
            >
              <Inspector />
            </div>
          )}
        </div>
        {dock(false)}
      </>
    );
  }

  const columns = <Columns showPalette={showPalette} showInspector={showInspector} />;
  if (!dockOpen) {
    return (
      <>
        <div className="flex min-h-0 flex-1">{columns}</div>
        {dock(false)}
      </>
    );
  }
  return <Rows columns={columns} dock={dock(true)} />;
}

function Columns({ showPalette, showInspector }: { showPalette: boolean; showInspector: boolean }) {
  const panelIds = [showPalette && 'palette', 'canvas', showInspector && 'inspector'].filter(
    (id): id is string => Boolean(id),
  );
  const layout = useDefaultLayout({
    id: 'systemcraft.editor.columns',
    panelIds,
    storage: layoutStorage,
    onlySaveAfterUserInteractions: true,
  });
  return (
    <ResizablePanelGroup
      orientation="horizontal"
      defaultLayout={layout.defaultLayout}
      onLayoutChanged={layout.onLayoutChanged}
    >
      {showPalette && (
        <>
          <ResizablePanel
            id="palette"
            data-tour="palette"
            {...PANEL_SIZES.palette}
            className="flex flex-col bg-surface"
          >
            <Palette />
          </ResizablePanel>
          <ResizableHandle aria-label="Resize the components panel" />
        </>
      )}
      <ResizablePanel id="canvas" {...PANEL_SIZES.canvas} className="flex">
        <main className="relative min-w-0 flex-1" aria-label="Design canvas">
          <Canvas />
        </main>
      </ResizablePanel>
      {showInspector && (
        <>
          <ResizableHandle aria-label="Resize the inspector" />
          <ResizablePanel
            id="inspector"
            data-tour="inspector"
            {...PANEL_SIZES.inspector}
            className="flex flex-col bg-surface"
          >
            <Inspector />
          </ResizablePanel>
        </>
      )}
    </ResizablePanelGroup>
  );
}

function Rows({ columns, dock }: { columns: ReactNode; dock: ReactNode }) {
  const layout = useDefaultLayout({
    id: 'systemcraft.editor.rows',
    panelIds: ['main', 'dock'],
    storage: layoutStorage,
    onlySaveAfterUserInteractions: true,
  });
  return (
    <ResizablePanelGroup
      orientation="vertical"
      className={cn('min-h-0 flex-1')}
      defaultLayout={layout.defaultLayout}
      onLayoutChanged={layout.onLayoutChanged}
    >
      <ResizablePanel id="main" {...PANEL_SIZES.main} className="flex">
        {columns}
      </ResizablePanel>
      <ResizableHandle aria-label="Resize the results" />
      <ResizablePanel id="dock" {...PANEL_SIZES.dock} className="flex flex-col">
        {dock}
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
