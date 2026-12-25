import {
  type ArchitectureDoc,
  type BranchId,
  type Bundles,
  type EngineInput,
  isMoveError,
  type Move,
  type PolicyContext,
  type SearchPosition,
  type SearchSpace,
  type SizingChoice,
  standInOf,
} from '@systemcraft/domain';
import { swapGuard } from '@systemcraft/knowledge';
import { applyMove } from '../moves/apply-move.js';
import { inputHash } from '../sizer/assess.js';
import { applySizing, currentSizing } from '../sizer/choices.js';

// Stable positions in S (CONTRACTS §3.5): a branch is `b` plus one bit per switch, and a position is the mixed-radix
// number of its size choices, last node fastest.

export type Space = Pick<SearchSpace, 'switches' | 'sizing' | 'locks'>;

/** Every switch off or on. A space holds at most 256 topologies, so the shift cannot overflow. */
const topologies = (space: Space): number => 1 << space.switches.length;

/** Every topology, in ID order. */
export const branchIds = (space: Space): BranchId[] =>
  Array.from(
    { length: topologies(space) },
    (_, n) =>
      `b${space.switches.length === 0 ? '' : n.toString(2).padStart(space.switches.length, '0')}`,
  );

export const positionsPerBranch = (space: Space): number =>
  space.sizing.reduce((product, s) => product * s.choices.length, 1);

export const totalPositions = (space: Space): number =>
  topologies(space) * positionsPerBranch(space);

export const switchesOn = (space: Space, branchId: BranchId): Space['switches'] =>
  space.switches.filter((_, i) => branchId[i + 1] === '1');

/** One choice index per sized node. */
export function digitsOf(space: Space, index: number): number[] {
  const digits = new Array<number>(space.sizing.length).fill(0);
  let rest = index;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    const radix = space.sizing[i]?.choices.length ?? 1;
    digits[i] = rest % radix;
    rest = Math.floor(rest / radix);
  }
  return digits;
}

/** The policy with the locks of the space added, so a lock binds moves and predicates alike. */
export const lockedPolicy = (policy: PolicyContext, space: Pick<Space, 'locks'>): PolicyContext => {
  const known = new Set(policy.locks.map((l) => `${l.nodeId}:${l.what}`));
  return {
    ...policy,
    locks: [...policy.locks, ...space.locks.filter((l) => !known.has(`${l.nodeId}:${l.what}`))],
  };
};

export interface MoveProblem {
  kind: 'blocked' | 'invalid';
  ruleId?: string;
  message: string;
}

const GUARDED_TARGET: Readonly<Record<string, (move: Move) => string>> = {
  apigw_to_alb: () => 'loadBalancer.alb',
  make_async_via_queue: () => 'queue.sqs',
  swap: (move) => String(move.params['target']),
};

/** The policy check that every move passes before it changes a design (A§5.13). */
export function moveProblem(
  doc: ArchitectureDoc,
  move: Move,
  policy: PolicyContext,
  bundles: Bundles,
): MoveProblem | null {
  const site = move.targetIds[0] ?? '';
  const standIn = doc.nodes.find((n) => n.id === site && standInOf(n));
  if (standIn) return { kind: 'invalid', message: `${site} stands for something else` };
  const target = GUARDED_TARGET[move.moveId];
  if (!target) {
    const locked =
      move.moveId === 'apigw_rest_to_http' &&
      policy.locks.some((l) => l.nodeId === site && l.what === 'variant');
    return locked ? { kind: 'blocked', ruleId: 'lock', message: `${site} is locked` } : null;
  }
  const nodeId =
    move.moveId === 'make_async_via_queue' ? doc.edges.find((e) => e.id === site)?.source : site;
  const guard =
    nodeId === undefined ? undefined : swapGuard(doc, nodeId, target(move), policy, bundles);
  if (!guard) return { kind: 'invalid', message: `${move.moveId} does not apply to ${site}` };
  return guard.blocker
    ? { kind: 'blocked', ruleId: guard.blocker.ruleId, message: guard.blocker.message }
    : null;
}

export type Topology = { doc: ArchitectureDoc } | { problem: MoveProblem };

/** The branch's design with its moves applied in declared order and every size as in the baseline. */
export function topologyOf(
  doc: ArchitectureDoc,
  space: Space,
  branchId: BranchId,
  policy: PolicyContext,
  bundles: Bundles,
): Topology {
  let current = doc;
  for (const { move } of switchesOn(space, branchId)) {
    const problem = moveProblem(current, move, policy, bundles);
    if (problem) return { problem };
    const next = applyMove(current, move);
    if (isMoveError(next))
      return {
        problem: {
          kind: next.code === 'E_MOVE_BLOCKED' ? 'blocked' : 'invalid',
          ...(next.ruleId ? { ruleId: next.ruleId } : {}),
          message: next.message,
        },
      };
    current = next;
  }
  return { doc: current };
}

/**
 * Whether each declared size still applies in a branch. It does not when a move removed the node or changed its
 * variant; then only the node's first choice counts and the others repeat it.
 */
export function sizable(space: Space, base: ArchitectureDoc, doc: ArchitectureDoc): boolean[] {
  return space.sizing.map(({ nodeId }) => {
    const now = doc.nodes.find((n) => n.id === nodeId);
    return now !== undefined && now.variant === base.nodes.find((n) => n.id === nodeId)?.variant;
  });
}

export const sizesAt = (
  space: Space,
  applies: readonly boolean[],
  digits: readonly number[],
): SizingChoice[] =>
  space.sizing.flatMap(({ nodeId, choices }, i) =>
    applies[i] ? [{ nodeId, ...choices[digits[i] ?? 0] }] : [],
  );

/** The engine input at one position, or null when the branch's moves do not apply. */
export function inputAt(
  input: EngineInput,
  space: Space,
  position: SearchPosition,
  policy: PolicyContext,
  bundles: Bundles,
): EngineInput | null {
  const topology = topologyOf(
    input.doc,
    space,
    position.branchId,
    lockedPolicy(policy, space),
    bundles,
  );
  if ('problem' in topology) return null;
  const applies = sizable(space, input.doc, topology.doc);
  const sizes = sizesAt(space, applies, digitsOf(space, position.index));
  return { ...input, doc: applySizing(topology.doc, sizes, bundles) };
}

const sameMove = (a: Move, b: Move): boolean =>
  a.moveId === b.moveId &&
  a.targetIds.join() === b.targetIds.join() &&
  (a.params['target'] ?? null) === (b.params['target'] ?? null);

/**
 * Where a design made with `moves` lies in the space, or null when the space does not hold it. The position is read
 * back into a design and compared, so a design is never counted as searched because it looks similar.
 */
export function positionOf(
  input: EngineInput,
  space: Space,
  moves: readonly Move[],
  doc: ArchitectureDoc,
  policy: PolicyContext,
  bundles: Bundles,
): SearchPosition | null {
  const on = space.switches.map((s) => moves.some((m) => sameMove(m, s.move)));
  if (on.filter(Boolean).length !== moves.length) return null;
  const branchId: BranchId = `b${on.map((x) => (x ? '1' : '0')).join('')}`;
  let index = 0;
  for (const { nodeId, choices } of space.sizing) {
    const node = doc.nodes.find((n) => n.id === nodeId);
    const now = node && currentSizing(node, bundles);
    const same = node?.variant === input.doc.nodes.find((n) => n.id === nodeId)?.variant;
    // A node the moves removed or replaced has one position only: its first choice.
    const digit =
      now && same
        ? choices.findIndex(
            (c) => c.tier === now.tier && c.replicas === now.replicas && c.shards === now.shards,
          )
        : 0;
    if (digit < 0) return null;
    index = index * choices.length + digit;
  }
  const position = { branchId, index };
  const held = inputAt(input, space, position, policy, bundles);
  return held && inputHash(held, bundles) === inputHash({ ...input, doc }, bundles)
    ? position
    : null;
}
