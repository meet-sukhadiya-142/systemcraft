import type { ElkNode } from 'elkjs/lib/elk-api';
import { getProjectState } from '../store/projectStore';
import type { DocMaps, Position } from '../store/toDoc';
import { moveNodes } from './operations';

// E2-D1-03 tidy (`L`, A§6.2): a deterministic layered layout, left to right, computed by elkjs (A§4.9). Nodes and
// edges are given to ELK sorted by ID with fixed sizes, so the same document always gives the same positions whatever
// its array order or what the DOM measured. The result is applied as one undoable edit of `layout` only: positions are
// excluded from the engine input hash, so the preview worker is never asked to evaluate it.

/** The ComponentNode card size (w-60, about three text rows), fixed so the layout never depends on measuring. */
export const TIDY_NODE_WIDTH = 240;
export const TIDY_NODE_HEIGHT = 96;

const LAYOUT_OPTIONS: Record<string, string> = {
  'elk.algorithm': 'layered',
  'elk.direction': 'RIGHT',
  'elk.edgeRouting': 'POLYLINE',
  'elk.randomSeed': '1',
  'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
  'elk.layered.spacing.nodeNodeBetweenLayers': '80',
  'elk.spacing.nodeNode': '40',
  'elk.spacing.componentComponent': '80',
  'elk.padding': '[top=40,left=40,bottom=40,right=40]',
};

type Layouter = { layout(graph: ElkNode): Promise<ElkNode> };

let layouter: Promise<Layouter> | null = null;

/** elkjs is loaded on first use, in its own chunk, and runs on the main thread (no web worker). */
function elk(): Promise<Layouter> {
  layouter ??= import('elkjs/lib/elk.bundled.js').then(
    ({ default: ELK }) => new ELK(),
    (error: unknown) => {
      layouter = null;
      throw error;
    },
  );
  return layouter;
}

const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Positions for every node of the document; edges whose ends are missing (an invalid graph) are left out. */
export async function computeTidyLayout(doc: DocMaps): Promise<Record<string, Position>> {
  const nodeIds = Object.keys(doc.nodesById).sort(byId);
  if (nodeIds.length === 0) {
    return {};
  }
  const present = new Set(nodeIds);
  const edges = Object.values(doc.edgesById)
    .filter(
      (edge) => present.has(edge.source) && present.has(edge.target) && edge.source !== edge.target,
    )
    .sort((a, b) => byId(a.id, b.id))
    .map((edge) => ({ id: edge.id, sources: [edge.source], targets: [edge.target] }));
  const graph: ElkNode = {
    id: 'root',
    layoutOptions: LAYOUT_OPTIONS,
    children: nodeIds.map((id) => ({ id, width: TIDY_NODE_WIDTH, height: TIDY_NODE_HEIGHT })),
    edges,
  };
  const laidOut = await (await elk()).layout(graph);
  const positions: Record<string, Position> = {};
  for (const child of laidOut.children ?? []) {
    if (present.has(child.id) && child.x !== undefined && child.y !== undefined) {
      positions[child.id] = { x: Math.round(child.x), y: Math.round(child.y) };
    }
  }
  return positions;
}

/** `L`: tidies the current document as one layout edit. Resolves false when nothing moved or editing is frozen. */
export async function tidyLayout(): Promise<boolean> {
  const positions = await computeTidyLayout(getProjectState().doc);
  return moveNodes(positions);
}
