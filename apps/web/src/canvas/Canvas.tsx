import {
  Background,
  ControlButton,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  NodeChangeset,
  useReactFlow,
  type Connection,
  type EdgeChange,
  type IsValidConnection,
  type NodeChange,
  type OnEdgesChange,
  type OnNodeDrag,
  type OnNodesChange,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Network } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type DragEvent } from 'react';
import { errorMessage } from '../api/client';
import { useCatalog } from '../api/queries';
import {
  getProjectState,
  setSelection,
  useProjectStore,
  type Selection,
} from '../store/projectStore';
import type { DocMaps } from '../store/toDoc';
import { edgeIssues, indexCatalog, replicaControl, type CatalogIndex } from './connect';
import { CanvasCatalogContext } from './context';
import { PALETTE_DRAG_TYPE } from './dnd';
import { FlowEdge, type FlowEdgeType } from './edges/FlowEdge';
import {
  ComponentNode,
  issuesByNode,
  nodeAccessibleName,
  type ComponentFlowNode,
  type NodeIssues,
} from './nodes/ComponentNode';
import { addNode, connectNodes, moveNodes } from './operations';
import { ShortcutHelp, useCanvasShortcuts } from './shortcuts';
import { tidyLayout } from './tidy';

// E2-D1-03: React Flow controlled by the store's doc. Positions move locally while dragging and are committed once,
// on drag end; selection lives in the store; connecting goes through edgeId() and resolveEdgeRule.

const nodeTypes = { component: ComponentNode };
const edgeTypes = { flow: FlowEdge };

function buildNodes(
  doc: DocMaps,
  selection: Selection,
  catalog: CatalogIndex | null,
  issues: ReadonlyMap<string, NodeIssues>,
  frozen: boolean,
  previous: readonly ComponentFlowNode[],
): ComponentFlowNode[] {
  const previousById = new Map(previous.map((node) => [node.id, node]));
  const selected = new Set(selection.nodeIds);
  const nodes: ComponentFlowNode[] = [];
  doc.nodeOrder.forEach((id, index) => {
    const spec = doc.nodesById[id];
    if (spec === undefined) {
      return;
    }
    const position = doc.layout[id] ?? {
      x: 80 + (index % 4) * 260,
      y: 80 + Math.floor(index / 4) * 170,
    };
    const variant = catalog?.variants.get(spec.variant);
    const nodeIssues = issues.get(id) ?? null;
    const old = previousById.get(id);
    const isSelected = selected.has(id);
    if (
      old !== undefined &&
      old.data.spec === spec &&
      old.data.variant === variant &&
      old.data.issues?.lines === nodeIssues?.lines &&
      old.data.frozen === frozen &&
      old.selected === isSelected &&
      old.position.x === position.x &&
      old.position.y === position.y
    ) {
      nodes.push(old);
      return;
    }
    const data = {
      spec,
      variant,
      replicas: replicaControl(spec, variant),
      issues: nodeIssues,
      frozen,
    };
    nodes.push({
      id,
      type: 'component',
      position,
      selected: isSelected,
      data,
      ariaLabel: nodeAccessibleName(data),
      ...(old?.measured === undefined ? {} : { measured: old.measured }),
    });
  });
  return nodes;
}

function buildEdges(
  doc: DocMaps,
  selection: Selection,
  catalog: CatalogIndex | null,
): FlowEdgeType[] {
  const selected = new Set(selection.edgeIds);
  const edges: FlowEdgeType[] = [];
  for (const id of doc.edgeOrder) {
    const spec = doc.edgesById[id];
    if (spec === undefined) {
      continue;
    }
    edges.push({
      id,
      source: spec.source,
      target: spec.target,
      type: 'flow',
      selected: selected.has(id),
      markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18 },
      data: { spec, issues: catalog === null ? [] : edgeIssues(spec, doc, catalog) },
      ariaLabel: `${spec.source} to ${spec.target}, ${spec.mode}`,
    });
  }
  return edges;
}

function selectionAfter(
  changes: readonly (NodeChange<ComponentFlowNode> | EdgeChange<FlowEdgeType>)[],
  kind: 'nodeIds' | 'edgeIds',
): void {
  const current = getProjectState().selection;
  const ids = new Set(current[kind]);
  let touched = false;
  for (const change of changes) {
    if (change.type === 'select') {
      touched = true;
      if (change.selected) ids.add(change.id);
      else ids.delete(change.id);
    }
  }
  if (touched) {
    setSelection({ ...current, [kind]: [...ids] });
  }
}

function CanvasView({ catalog }: { catalog: CatalogIndex | null }) {
  const doc = useProjectStore((state) => state.doc);
  const selection = useProjectStore((state) => state.selection);
  const frozen = useProjectStore((state) => state.sync.frozen);
  const savedIssues = useProjectStore((state) => state.sync.issues);
  const issues = useMemo(() => issuesByNode(savedIssues), [savedIssues]);
  const flow = useReactFlow<ComponentFlowNode, FlowEdgeType>();
  const [nodes, setNodes] = useState<ComponentFlowNode[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    setNodes((previous) => buildNodes(doc, selection, catalog, issues, frozen, previous));
  }, [doc, selection, catalog, issues, frozen]);
  const edges = useMemo(() => buildEdges(doc, selection, catalog), [doc, selection, catalog]);

  const onNodesChange: OnNodesChange<ComponentFlowNode> = useCallback((changeset) => {
    const changes = changeset.toArray();
    // Dragging and measuring stay local; the doc changes once, on drag end.
    const local = changes.filter(
      (change) => change.type === 'position' || change.type === 'dimensions',
    );
    if (local.length > 0) {
      setNodes((current) => new NodeChangeset<ComponentFlowNode>(local).applyTo(current));
    }
    // A settled position (drag end, or arrow keys on a selected node) is one layout edit.
    const settled: Record<string, { x: number; y: number }> = {};
    for (const change of changes) {
      if (change.type === 'position' && change.dragging !== true && change.position !== undefined) {
        settled[change.id] = change.position;
      }
    }
    if (Object.keys(settled).length > 0) {
      moveNodes(settled);
    }
    selectionAfter(changes, 'nodeIds');
  }, []);

  const onEdgesChange: OnEdgesChange<FlowEdgeType> = useCallback((changeset) => {
    selectionAfter(changeset.toArray(), 'edgeIds');
  }, []);

  const onNodeDragStop: OnNodeDrag<ComponentFlowNode> = useCallback((_event, _node, dragged) => {
    moveNodes(Object.fromEntries(dragged.map((node) => [node.id, node.position])));
  }, []);

  const isValidConnection: IsValidConnection<FlowEdgeType> = useCallback(
    (connection) => connection.source !== connection.target,
    [],
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      if (catalog === null) {
        return;
      }
      try {
        const plan = connectNodes(catalog, connection.source, connection.target);
        setNotice(plan.ok ? null : plan.message);
      } catch (error) {
        setNotice(errorMessage(error));
      }
    },
    [catalog],
  );

  const onDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (event.dataTransfer.types.includes(PALETTE_DRAG_TYPE)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    }
  }, []);

  const onDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      const variantId = event.dataTransfer.getData(PALETTE_DRAG_TYPE);
      if (variantId === '' || catalog === null) {
        return;
      }
      event.preventDefault();
      const position = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
      addNode(catalog, variantId, position);
    },
    [catalog, flow],
  );

  const tidy = useCallback(() => {
    tidyLayout().then(
      (moved) => {
        // Frame the result once React Flow has the new positions.
        if (moved) setTimeout(() => void flow.fitView({ padding: 0.2 }), 0);
      },
      (error: unknown) => setNotice(`Tidy failed: ${errorMessage(error)}`),
    );
  }, [flow]);

  useCanvasShortcuts({
    catalog,
    tidy,
    fitView: () => void flow.fitView({ padding: 0.2 }),
    toggleHelp: () => setHelpOpen((open) => !open),
    closeHelp: () => setHelpOpen(false),
  });

  return (
    <div
      className="relative min-h-0 min-w-0 flex-1"
      data-testid="canvas"
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <ReactFlow<ComponentFlowNode, FlowEdgeType>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeDragStop={onNodeDragStop}
        onConnect={onConnect}
        isValidConnection={isValidConnection}
        deleteKeyCode={null}
        nodesDraggable={!frozen}
        nodesConnectable={!frozen}
        elementsSelectable={!frozen}
        fitView
        fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
        minZoom={0.1}
      >
        <Background gap={16} />
        <MiniMap pannable zoomable position="top-right" ariaLabel="Minimap" />
        <Controls showInteractive={false}>
          <ControlButton
            onClick={tidy}
            disabled={frozen}
            title="Tidy layout (L)"
            aria-label="Tidy layout"
          >
            <Network aria-hidden />
          </ControlButton>
        </Controls>
      </ReactFlow>
      {notice !== null ? (
        <p
          role="status"
          className="absolute top-2 left-1/2 -translate-x-1/2 rounded-md border bg-background px-3 py-1 text-sm shadow"
        >
          {notice}
        </p>
      ) : null}
      {helpOpen ? <ShortcutHelp onClose={() => setHelpOpen(false)} /> : null}
    </div>
  );
}

export function Canvas() {
  const catalog = useCatalog();
  const index = useMemo(() => (catalog.data ? indexCatalog(catalog.data) : null), [catalog.data]);
  return (
    <ReactFlowProvider>
      <CanvasCatalogContext.Provider value={index}>
        <CanvasView catalog={index} />
      </CanvasCatalogContext.Provider>
    </ReactFlowProvider>
  );
}
