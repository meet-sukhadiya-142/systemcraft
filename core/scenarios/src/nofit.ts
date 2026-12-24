import {
  type Bundles,
  type ComputedDelta,
  type ComputedOption,
  type EngineInput,
  type FailedCheck,
  isMoveError,
  type Move,
  type MoveId,
  type PolicyContext,
  type ScenarioComputation,
  type ValidResult,
} from '@systemcraft/domain';
import { eligibility, swapGuard } from '@systemcraft/knowledge';
import { applyMove, currentSizing, variantOf } from '@systemcraft/optimizer';
import { finite, overloaded, writesAlone } from './facts.js';
import { evaluateOption, totalOf, validResult } from './option.js';
import { nodeSizer } from './sizes.js';

// The deterministic no-fit action (A§9.7.1): one failed check, one site, the first move that measurably helps.

type NoFit = NonNullable<ScenarioComputation['comparison']['noFit']>;
type CheckId = FailedCheck['check'];
type FixSite = 'gateway' | 'pool' | 'primaryWrites' | 'replicaReads';
type EffectMetric = Extract<ComputedDelta['metric'], 'monthlyCost' | 'systemMaxRps' | 'e2eMs'>;

const FIXES: Readonly<Partial<Record<`${CheckId}:${FixSite}`, readonly MoveId[]>>> = {
  'budget:gateway': ['apigw_to_alb', 'apigw_rest_to_http'],
  'budget:pool': ['to_graviton'],
  'throughput:gateway': ['apigw_to_alb'],
  'throughput:primaryWrites': ['scale_vertical'],
  'throughput:replicaReads': ['add_read_replicas', 'scale_vertical'],
  'throughput:pool': ['scale_horizontal', 'scale_vertical'],
  'latency:pool': ['scale_vertical', 'scale_horizontal'],
};
const CHECK_ORDER = ['budget', 'throughput', 'latency'] as const;
const EFFECT: Readonly<Record<CheckId, EffectMetric>> = {
  budget: 'monthlyCost',
  throughput: 'systemMaxRps',
  latency: 'e2eMs',
};
const RESIZES = new Set<MoveId>(['scale_vertical', 'scale_horizontal', 'add_read_replicas']);

const failures = (result: ValidResult): FailedCheck[] =>
  result.verdict.checks.flatMap((c) =>
    c.status === 'FAIL' ? [{ ...c, status: 'FAIL' as const }] : [],
  );

/** The violation relative to its target; infinite when unstable, unbounded or against a zero target. */
const gap = (check: FailedCheck): number =>
  check.target > 0
    ? Math.abs(finite(check.actual) - check.target) / check.target
    : Number.POSITIVE_INFINITY;

const worstGap = (result: ValidResult, check: CheckId): number =>
  Math.max(0, ...failures(result).flatMap((c) => (c.check === check ? [gap(c)] : [])));

export interface FixTarget {
  check: CheckId;
  nodeId: string;
  /** Null when no fix is known for this kind of component. */
  site: FixSite | null;
}

export function fixTarget(
  input: EngineInput,
  result: ValidResult,
  policy: PolicyContext,
  bundles: Bundles,
): FixTarget | null {
  const failed = failures(result);
  const check = CHECK_ORDER.find((id) => failed.some((c) => c.check === id));
  if (!check) return null;
  const place = (c: FailedCheck) => `${c.regime ?? ''} ${c.limiting?.nodeId ?? ''}`;
  const [worst] = failed
    .filter((c) => c.check === check)
    .sort((a, b) =>
      gap(a) === gap(b) ? (place(a) < place(b) ? -1 : 1) : gap(a) > gap(b) ? -1 : 1,
    );
  const dearest =
    result.cost.status === 'AVAILABLE'
      ? Object.entries(result.cost.byNode).sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))[0]
      : undefined;
  const nodeId = check === 'budget' ? dearest?.[0] : worst?.limiting?.nodeId;
  const node = input.doc.nodes.find((n) => n.id === nodeId);
  if (!node) return null;

  const site = (): FixSite | null => {
    if (node.variant === 'apiGateway.http' || node.variant === 'apiGateway.rest') return 'gateway';
    const archetype = variantOf(node, bundles)?.archetype;
    if (archetype === 'pool.instances') return 'pool';
    if (archetype !== 'store.primaryReplica' || check !== 'throughput') return null;
    const writes = writesAlone(result, node.id);
    if (writes === null) return null;
    if (overloaded(writes, input.doc.constraints.feasibilityMode)) return 'primaryWrites';
    // Replicas may lag, so they are no fix where reads must be strongly consistent (TR-16).
    return policy.traits.includes('strong_consistency') ? null : 'replicaReads';
  };
  return { check, nodeId: node.id, site: site() };
}

/** The concrete move on the node, or why it cannot be tried. */
function propose(
  input: EngineInput,
  nodeId: string,
  moveId: MoveId,
  policy: PolicyContext,
  bundles: Bundles,
): Move | string {
  const move = (params: Move['params'] = {}): Move => ({ moveId, targetIds: [nodeId], params });
  const locked = (what: 'tier' | 'variant') =>
    policy.locks.some((l) => l.nodeId === nodeId && l.what === what);
  switch (moveId) {
    case 'apigw_to_alb':
      return (
        swapGuard(input.doc, nodeId, 'loadBalancer.alb', policy, bundles)?.blocker?.message ??
        move()
      );
    case 'apigw_rest_to_http':
      return locked('variant') ? `${nodeId} is locked` : move();
    case 'to_graviton':
      return locked('tier') ? `${nodeId} is locked` : move();
    case 'scale_vertical': {
      const tier = nodeSizer(input, nodeId, policy, bundles)?.vertical()?.choice.tier;
      return tier === undefined ? 'No larger size is available' : move({ tier });
    }
    default: {
      const count = nodeSizer(input, nodeId, policy, bundles)?.horizontal()?.choice.replicas;
      if (count === undefined) return 'No higher count is available';
      return move(moveId === 'add_read_replicas' ? { count } : { replicas: count });
    }
  }
}

/** The closest option's patch plus the move. A new size is stored as a size, so replaying the patch repeats it. */
function patchWith(
  option: ComputedOption,
  move: Move,
  doc: EngineInput['doc'],
  bundles: Bundles,
): NonNullable<ComputedOption['patch']> {
  const { moves, sizing } = option.patch ?? { moves: [], sizing: [] };
  const [nodeId] = move.targetIds;
  const node = doc.nodes.find((n) => n.id === nodeId);
  const resized = RESIZES.has(move.moveId);
  const keep = node && (resized || sizing.some((s) => s.nodeId === nodeId));
  return {
    moves: resized ? moves : [...moves, move],
    sizing: [
      ...sizing.filter((s) => s.nodeId !== nodeId),
      ...(keep ? [{ nodeId: node.id, ...currentSizing(node, bundles) }] : []),
    ],
  };
}

const percent = (value: number): string =>
  Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : 'an unbounded amount';

/** Checks that newly fail, and other checks that fail by more. */
function regressions(before: ValidResult, after: ValidResult, target: CheckId): CheckId[] {
  const key = (c: FailedCheck) => `${c.check}:${c.regime ?? ''}`;
  const was = new Map(failures(before).map((c) => [key(c), gap(c)]));
  const worse = failures(after).filter((c) => {
    const old = was.get(key(c));
    return old === undefined || (c.check !== target && gap(c) > old);
  });
  return [...new Set(worse.map((c) => c.check))];
}

export interface NextStep {
  noFit: NoFit;
  /** The trial that helped, kept as its own option so its run can be opened. */
  option: ComputedOption | null;
}

export function nextStep(
  closest: ComputedOption,
  policy: PolicyContext,
  bundles: Bundles,
  effectPointer: (metric: EffectMetric) => string,
): NextStep {
  const trials: NoFit['trials'] = [];
  const { input } = closest;
  const before = validResult(closest);
  const target = input && before ? fixTarget(input, before, policy, bundles) : null;
  const fixes = (target?.site && FIXES[`${target.check}:${target.site}`]) ?? [];
  if (input && before && target)
    for (const moveId of fixes) {
      const skip = (reason: string) => trials.push({ moveId, status: 'skipped', reason });
      const move = propose(input, target.nodeId, moveId, policy, bundles);
      if (typeof move === 'string') {
        skip(move);
        continue;
      }
      const doc = applyMove(input.doc, move);
      if (isMoveError(doc)) {
        skip(doc.message);
        continue;
      }
      const option = evaluateOption(
        {
          optionKey: 'next',
          kind: 'next_action',
          label: `${closest.label}, then ${moveId}`,
          input: { ...input, doc },
          patch: patchWith(closest, move, doc, bundles),
          ...(closest.versionId ? { versionId: closest.versionId } : {}),
        },
        bundles,
      );
      const after = validResult(option);
      if (!after || totalOf(after) === null) {
        skip(
          after ? 'The changed design has no complete price' : 'The changed design is not valid',
        );
        continue;
      }
      const policyCheck = eligibility(doc, after, policy, bundles);
      const [broken] = [...policyCheck.gaps, ...policyCheck.violations];
      if (!policyCheck.eligible) {
        skip(`It breaks a requirement: ${broken?.outcome.predicateId ?? 'policy'}`);
        continue;
      }
      const from = worstGap(before, target.check);
      const to = worstGap(after, target.check);
      const effect = `${target.check} misses its target by ${percent(from)} before and ${
        to === 0 ? 'meets it' : `by ${percent(to)}`
      } after`;
      const worse = regressions(before, after, target.check);
      if (worse.length > 0 || !(to < from)) {
        const reason =
          worse.length > 0 ? `Makes ${worse.join(' and ')} worse` : `Does not help: ${effect}`;
        trials.push({ moveId, status: 'evaluated', reason });
        continue;
      }
      const pointer = effectPointer(EFFECT[target.check]);
      trials.push({ moveId, status: 'evaluated', reason: effect, effectPointer: pointer });
      return {
        noFit: {
          closestOptionId: closest.optionKey,
          action: { kind: 'try_move', nodeId: target.nodeId, moveId, effectPointer: pointer },
          trials,
        },
        option,
      };
    }
  return {
    noFit: { closestOptionId: closest.optionKey, action: { kind: 'run_architect' }, trials },
    option: null,
  };
}
