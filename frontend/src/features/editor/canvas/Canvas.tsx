import {
  Background,
  BackgroundVariant,
  type Connection,
  ConnectionMode,
  type EdgeChangeset,
  type FitViewOptions,
  MarkerType,
  MiniMap,
  type NodeChangeset,
  Panel,
  ReactFlow,
  useReactFlow,
} from '@xyflow/react';
import {
  LayoutGrid,
  Maximize,
  MousePointerClick,
  Route,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { type DragEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { CanvasLegend, HEALTH, markPreviewPaint, usePreview } from '@/features/results';
import { openAssistant, useAssistant } from '@/features/ai';
import { Button, Kbd, Tooltip, cn } from '@/shared/ui';
import { addVariant } from '../model/actions';
import { useNarrow } from '../useNarrow';
import { panelsOnItemClick } from './inspect';
import { checkEdge } from '../model/catalog';
import { useCatalogIndex } from '../model/context';
import { useEditor } from '../model/store';
import { useView } from '../model/view';
import { deriveCanvas } from './derive';
import { settledPositions } from './moves';
import { FlowEdge, edgeColour } from './FlowEdge';
import { tidyLayout } from './layout';
import { ServiceNode } from './ServiceNode';
import { type FlowEdgeType, NODE_WIDTH, type ServiceNodeType } from './types';
import { fitAll, fitOptions, viewport } from './viewport';

export const VARIANT_MIME = 'application/x-systemcraft-variant';

const nodeTypes = { service: ServiceNode };
const edgeTypes = { flow: FlowEdge };
const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

/**
 * The canvas (EDT-03). The document in the store is the truth; React Flow gets a derived view. Drag
 * positions live in a local overlay and commit to the document once, on release, as one undo step.
 */
export function Canvas() {
  const index = useCatalogIndex();
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const readOnly = useEditor((s) => s.readOnly);
  const result = usePreview((s) => s.result);
  const shown = usePreview((s) => s.lastValid);
  const previous = usePreview((s) => s.previousValid);
  const stale = usePreview((s) => s.stale);
  const seq = usePreview((s) => s.seq);
  const regime = useView((s) => s.regime);
  const highlightedPath = useView((s) => s.highlightedPath);
  const spotlight = useView((s) => s.spotlight);
  const setView = useView((s) => s.set);
  const flow = useReactFlow();
  const narrow = useNarrow();
  // A click on a component or connection opens the inspector if it was closed (also a re-click of the
  // item already selected, which changes no selection), in place of the AI panel if that is open.
  const inspectOnClick = useCallback(() => {
    const change = panelsOnItemClick(useView.getState(), useAssistant.getState().open, narrow);
    if (!change) return;
    if (change.closeAssistant) useAssistant.setState({ open: false });
    useView.getState().set(change.view);
  }, [narrow]);
  const [overlay, setOverlay] = useState<Record<string, { x: number; y: number }>>({});
  const [measured, setMeasured] = useState<Record<string, { width: number; height: number }>>({});
  const frame = useRef<HTMLDivElement>(null);
  const [roomy, setRoomy] = useState(true);

  // Refit while the user has not moved the view, so opening the dock or resizing keeps the design in
  // sight. The minimap only shows when there is room for it beside the design.
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    viewport.fitted = true;
    let last: { width: number; height: number } | null = null;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      const room = width >= 640 && height >= 400;
      viewport.compact = !room;
      setRoomy(room);
      const changed = last ? last.width !== width || last.height !== height : !room;
      if (changed && viewport.fitted) {
        void fitAll(flow.fitView, 0);
      }
      last = { width, height };
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [flow]);

  const derived = useMemo(
    () =>
      deriveCanvas(
        doc,
        index,
        { result, shown, previous, stale },
        regime,
        highlightedPath,
        spotlight,
      ),
    [doc, index, result, shown, previous, stale, regime, highlightedPath, spotlight],
  );

  // RES-NFR-01: the React commit that drew this reply, measured from its submit mark.
  useEffect(() => markPreviewPaint(seq), [seq]);

  const nodes = useMemo<ServiceNodeType[]>(
    () =>
      doc.nodes.map((spec) => ({
        id: spec.id,
        type: 'service',
        position: overlay[spec.id] ?? doc.layout[spec.id] ?? { x: 0, y: 0 },
        data: derived.nodes.get(spec.id)!,
        selected: selection.nodes.includes(spec.id),
        measured: measured[spec.id],
        ariaRole: 'group',
      })),
    [doc.nodes, doc.layout, overlay, derived, selection.nodes, measured],
  );

  const edges = useMemo<FlowEdgeType[]>(() => {
    const names = new Map(doc.nodes.map((n) => [n.id, n.label || n.id]));
    return doc.edges.map((spec) => {
      const data = derived.edges.get(spec.id)!;
      const selected = selection.edges.includes(spec.id);
      const color = edgeColour(data, selected);
      return {
        id: spec.id,
        source: spec.source,
        target: spec.target,
        type: 'flow',
        data,
        selected,
        markerEnd: { type: MarkerType.ArrowClosed, color, width: 14, height: 14 },
        ariaLabel: [
          `${spec.mode === 'sync' ? 'Sync' : 'Async'} connection from ${names.get(spec.source) ?? spec.source} to ${names.get(spec.target) ?? spec.target}`,
          data.label?.short,
          data.critical ? 'on the critical path' : data.miss ? 'on the cache-miss path' : null,
        ]
          .filter(Boolean)
          .join(', '),
      };
    });
  }, [doc.nodes, doc.edges, derived, selection.edges]);

  const onNodesChange = useCallback((changes: NodeChangeset<ServiceNodeType>) => {
    let positions: Record<string, { x: number; y: number }> | null = null;
    let dims: Record<string, { width: number; height: number }> | null = null;
    let selected: string[] | null = null;
    for (const change of changes) {
      if (change.type === 'position' && change.position) {
        positions ??= {};
        positions[change.id] = change.position;
      } else if (change.type === 'dimensions' && change.dimensions) {
        dims ??= {};
        dims[change.id] = change.dimensions;
      } else if (change.type === 'select') {
        selected ??= [...useEditor.getState().selection.nodes];
        const at = selected.indexOf(change.id);
        if (change.selected && at < 0) selected.push(change.id);
        if (!change.selected && at >= 0) selected.splice(at, 1);
      }
    }
    const settled = settledPositions(changes);
    if (settled) {
      useEditor.getState().moveNodes(settled);
      setOverlay((prev) => {
        const next = { ...prev, ...positions };
        for (const id of Object.keys(settled)) delete next[id];
        return next;
      });
    } else if (positions) setOverlay((prev) => ({ ...prev, ...positions }));
    if (dims) setMeasured((prev) => ({ ...prev, ...dims }));
    if (selected && !sameSet(selected, useEditor.getState().selection.nodes)) {
      useEditor.getState().select({ nodes: selected });
    }
  }, []);

  const onEdgesChange = useCallback((changes: EdgeChangeset<FlowEdgeType>) => {
    let selected: string[] | null = null;
    for (const change of changes) {
      if (change.type !== 'select') continue;
      selected ??= [...useEditor.getState().selection.edges];
      const at = selected.indexOf(change.id);
      if (change.selected && at < 0) selected.push(change.id);
      if (!change.selected && at >= 0) selected.splice(at, 1);
    }
    if (selected && !sameSet(selected, useEditor.getState().selection.edges)) {
      useEditor.getState().select({ edges: selected });
    }
  }, []);

  const onDragStop = useCallback((_: unknown, __: unknown, dragged: ServiceNodeType[]) => {
    useEditor.getState().moveNodes(Object.fromEntries(dragged.map((n) => [n.id, n.position])));
    setOverlay({});
  }, []);

  const isValidConnection = useCallback(
    (c: Connection | FlowEdgeType) =>
      c.source !== c.target &&
      !useEditor.getState().doc.edges.some((e) => e.source === c.source && e.target === c.target),
    [],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      const state = useEditor.getState();
      const source = state.doc.nodes.find((n) => n.id === c.source);
      const target = state.doc.nodes.find((n) => n.id === c.target);
      if (!source || !target) return;
      const check = checkEdge(index, source, target);
      state.connect(source.id, target.id, check.mode);
      if (!check.ok) {
        toast.warning(`${source.label} → ${target.label} is not an allowed connection`, {
          description:
            'It stays on the canvas so you can fix it; the engine reports it as an issue.',
        });
      }
    },
    [index],
  );

  const onDrop = useCallback(
    (event: DragEvent) => {
      const variantId = event.dataTransfer.getData(VARIANT_MIME);
      if (!variantId) return;
      event.preventDefault();
      const at = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
      addVariant(index, variantId, { x: at.x - NODE_WIDTH / 2, y: at.y - 40 });
    },
    [flow, index],
  );

  const criticalPathId = derived.overlays.critical?.witness.pathId ?? null;

  return (
    <div
      ref={frame}
      className="relative h-full w-full"
      data-tour="canvas"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(VARIANT_MIME)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={onDrop}
    >
      <ReactFlow<ServiceNodeType, FlowEdgeType>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        proOptions={{ hideAttribution: true }}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={inspectOnClick}
        onEdgeClick={inspectOnClick}
        onNodeDragStop={onDragStop}
        onSelectionDragStop={(e, dragged) => onDragStop(e, null, dragged)}
        onConnect={onConnect}
        nodesDraggable={!readOnly}
        nodesConnectable={!readOnly}
        isValidConnection={isValidConnection}
        connectionMode={ConnectionMode.Loose}
        connectionRadius={28}
        deleteKeyCode={null}
        multiSelectionKeyCode={['Meta', 'Shift', 'Control']}
        selectionKeyCode="Shift"
        snapToGrid
        snapGrid={[10, 10]}
        fitView
        fitViewOptions={fitOptions(0)}
        onMoveStart={(event) => {
          // Only user gestures carry an event; fits and focus animations do not.
          if (event) viewport.fitted = false;
        }}
        minZoom={0.2}
        maxZoom={2}
        aria-label="Architecture canvas"
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.4} color="var(--grid)" />
        {doc.nodes.length > 0 && roomy && (
          <MiniMap
            pannable
            zoomable
            className="!m-3 !overflow-hidden !rounded-lg !border !border-line !shadow-panel"
            width={168}
            height={108}
            nodeColor={(n) => {
              const health = (n as ServiceNodeType).data.health;
              return health ? HEALTH[health].color : 'var(--line-strong)';
            }}
            nodeStrokeWidth={0}
            nodeBorderRadius={6}
            ariaLabel="Mini map"
          />
        )}
        {/* The legend sits above the toolbar, in the space the fitted view keeps clear of nodes. */}
        <Panel position="bottom-left" className="!m-3 flex flex-col items-start gap-2">
          {shown && (
            <CanvasLegend
              critical={Boolean(derived.overlays.critical)}
              miss={Boolean(derived.overlays.miss)}
              stale={stale}
              defaultOpen={roomy}
            />
          )}
          <div className="flex items-center gap-0.5 rounded-xl border border-line bg-surface/95 p-1 shadow-panel backdrop-blur">
            <ToolButton label="Zoom in" onClick={() => void flow.zoomIn({ duration: 150 })}>
              <ZoomIn className="h-4 w-4" />
            </ToolButton>
            <ToolButton label="Zoom out" onClick={() => void flow.zoomOut({ duration: 150 })}>
              <ZoomOut className="h-4 w-4" />
            </ToolButton>
            <ToolButton
              label="Fit to screen"
              shortcut="F"
              onClick={() => void fitAll(flow.fitView)}
            >
              <Maximize className="h-4 w-4" />
            </ToolButton>
            <ToolButton
              label="Tidy layout"
              shortcut="L"
              onClick={() => void tidy(flow.fitView)}
              disabled={readOnly || doc.nodes.length < 2}
            >
              <LayoutGrid className="h-4 w-4" />
            </ToolButton>
            <span className="mx-0.5 h-5 w-px bg-line" />
            <ToolButton
              label="Highlight the critical path"
              pressed={Boolean(criticalPathId) && highlightedPath === criticalPathId}
              disabled={!criticalPathId}
              onClick={() =>
                setView({
                  highlightedPath: highlightedPath === criticalPathId ? null : criticalPathId,
                })
              }
            >
              <Route className="h-4 w-4" />
            </ToolButton>
          </div>
        </Panel>
      </ReactFlow>
      {doc.nodes.length === 0 && !readOnly && <EmptyCanvas />}
    </div>
  );
}

/** Lays out the whole graph and records it as one undoable move. */
export async function tidy(fitView?: (options?: FitViewOptions) => Promise<boolean>) {
  const doc = useEditor.getState().doc;
  if (doc.nodes.length < 2) return;
  try {
    const positions = await tidyLayout(doc);
    useEditor.getState().moveNodes(positions);
    // Two frames: React Flow applies the new positions on the commit after the store update.
    requestAnimationFrame(() => requestAnimationFrame(() => fitView && void fitAll(fitView, 300)));
  } catch (error) {
    toast.error('Could not tidy the layout', {
      description: error instanceof Error ? error.message : String(error),
    });
  }
}

function ToolButton({
  label,
  shortcut,
  onClick,
  disabled,
  pressed,
  children,
}: {
  label: string;
  shortcut?: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip
      content={
        <span className="flex items-center gap-2">
          {label} {shortcut && <Kbd>{shortcut}</Kbd>}
        </span>
      }
    >
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onClick}
        className={cn(pressed && 'bg-warning/15 text-warning hover:text-warning')}
      >
        {children}
      </Button>
    </Tooltip>
  );
}

function EmptyCanvas() {
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-y-auto p-6">
      <div className="flex w-full max-w-2xl flex-col gap-3 motion-safe:animate-[fade-up_200ms_ease-out] sm:flex-row">
        <section
          aria-label="Draw it yourself"
          className="flex flex-1 flex-col items-center gap-3 rounded-2xl border border-dashed border-line-strong bg-surface/80 px-6 py-7 text-center backdrop-blur"
        >
          <div className="rounded-xl border border-line bg-tile p-2.5 text-accent">
            <MousePointerClick className="h-5 w-5" />
          </div>
          <div className="text-[15px] font-semibold text-text">Start your architecture</div>
          <p className="text-sm text-muted">
            Drag a component from the palette, or press <Kbd>/</Kbd> to search and <Kbd>Enter</Kbd>{' '}
            to place it. Connect components by dragging from one handle to another.
          </p>
        </section>
        <section
          aria-label="Draft it with AI"
          className="flex flex-1 flex-col items-center gap-3 rounded-2xl border border-line-strong bg-surface/90 px-6 py-7 text-center shadow-panel backdrop-blur"
        >
          <div className="rounded-xl border border-line bg-tile p-2.5 text-accent">
            <Sparkles className="h-5 w-5" />
          </div>
          <div className="text-[15px] font-semibold text-text">Draft it with AI</div>
          <p className="text-sm text-muted">
            Describe what you need in plain words. AI proposes a design, and the engine sizes and
            checks it before anything reaches your canvas.
          </p>
          <Button
            variant="primary"
            className="pointer-events-auto mt-auto"
            onClick={() => openAssistant('draft')}
          >
            <Sparkles className="size-4" aria-hidden />
            Draft a design
          </Button>
        </section>
      </div>
    </div>
  );
}
