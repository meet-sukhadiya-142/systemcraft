import type { ArchitectureDoc, Move, PipelineDeps, SearchScope } from '@systemcraft/domain';
import { currentSizing, sizingDiff } from '@systemcraft/optimizer';
import { changesText } from './decision.js';

// What a design found by a search changes, in words (A§10.8). Everything is read from the two designs, never from a model.

type Doc = ArchitectureDoc;
type Deps = Pick<PipelineDeps, 'optimizer' | 'bundles'>;

/** Both designs' components and connections, so a removed gateway and an added queue both have a name. */
const merged = (a: Doc, b: Doc): Pick<Doc, 'nodes' | 'edges'> => ({
  nodes: [...a.nodes, ...b.nodes.filter((n) => !a.nodes.some((x) => x.id === n.id))],
  edges: [...a.edges, ...b.edges.filter((e) => !a.edges.some((x) => x.id === e.id))],
});

/** The moves of a branch of the space, and the design they lead to before anything is resized. */
function movedBy(deps: Deps, from: Doc, { space }: SearchScope, branchId: string) {
  const moves: Move[] = space.switches.filter((_, i) => branchId[i + 1] === '1').map((s) => s.move);
  let doc = from;
  for (const move of moves) {
    const next = deps.optimizer.applyMove(doc, move);
    if ('nodes' in next) doc = next;
  }
  return { moves, doc };
}

/** What a design of the space changes, by component name. */
export function changesAt(
  deps: Deps,
  from: Doc,
  scope: SearchScope,
  branchId: string,
  to: Doc,
): string {
  const moved = movedBy(deps, from, scope, branchId);
  const resized = sizingDiff(moved.doc, to, deps.bundles).map((s) => s.nodeId);
  return changesText(moved.moves, resized, merged(from, to));
}

/**
 * The part of a change that is enough on its own: one of its moves, else all of them without a new size. Null when it
 * takes the whole change, or when the change has no smaller part. The engine checks each, so nothing is assumed.
 */
export async function smallestPart(
  deps: Deps & Pick<PipelineDeps, 'engine'>,
  from: Doc,
  scope: SearchScope,
  branchId: string,
  to: Doc,
): Promise<{ changes: string; runId: string } | null> {
  const { moves, doc } = movedBy(deps, from, scope, branchId);
  const resizes = sizingDiff(doc, to, deps.bundles).length > 0;
  const parts: { moves: Move[]; doc: Doc }[] = [];
  if (moves.length > 1)
    for (const move of moves) {
      const next = deps.optimizer.applyMove(from, move);
      if ('nodes' in next) parts.push({ moves: [move], doc: next });
    }
  if (moves.length > 0 && resizes) parts.push({ moves, doc });
  for (const part of parts) {
    const checked = await deps.engine.run({ doc: part.doc });
    if (!checked.ok || checked.run.result.verdict.overall !== 'FEASIBLE') continue;
    return { changes: changesText(part.moves, [], merged(from, to)), runId: checked.run.runId };
  }
  return null;
}

/** The same with every size before and after: enough to make the change by hand. */
export function changesInFull(
  deps: Deps,
  from: Doc,
  scope: SearchScope,
  branchId: string,
  to: Doc,
): string {
  return inFull(deps, from, movedBy(deps, from, scope, branchId), to);
}

/** The same for moves that belong to no space, such as an idea of the model. */
export function movesInFull(deps: Deps, from: Doc, moves: Move[], to: Doc): string {
  let doc = from;
  for (const move of moves) {
    const next = deps.optimizer.applyMove(doc, move);
    if ('nodes' in next) doc = next;
  }
  return inFull(deps, from, { moves, doc }, to);
}

function inFull(
  deps: Deps,
  from: Doc,
  { moves, doc: moved }: { moves: Move[]; doc: Doc },
  to: Doc,
): string {
  const size = (doc: Doc, nodeId: string): string => {
    const node = doc.nodes.find((n) => n.id === nodeId);
    if (!node) return '';
    const { tier, replicas, shards } = currentSizing(node, deps.bundles);
    const count = replicas ?? shards;
    if (node.type === 'rdbms') {
      const readers = `${count ?? 0} read replica${count === 1 ? '' : 's'}`;
      return [tier, (count ?? 0) > 0 ? `with ${readers}` : ''].filter(Boolean).join(' ');
    }
    return [count === undefined ? '' : String(count), tier].filter(Boolean).join(' × ');
  };
  const sizes = sizingDiff(moved, to, deps.bundles).map(({ nodeId }) => {
    const name = to.nodes.find((n) => n.id === nodeId)?.label ?? nodeId;
    return `run ${name} on ${size(to, nodeId)} instead of ${size(moved, nodeId)}`;
  });
  return [changesText(moves, [], merged(from, to)), ...sizes].filter(Boolean).join('; ');
}
