import type {
  ArchitectureDoc,
  Bundles,
  DeclaredSpace,
  EngineInput,
  Move,
  PolicyContext,
  SearchLock,
  SizingValues,
  SpaceRequest,
  ValidResult,
} from '@systemcraft/domain';
import { isAurora, isMoveError, withoutRdsDeployment } from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import { eligibility } from '@systemcraft/knowledge';
import { applyMove } from '../moves/apply-move.js';
import { inputHash, numeric } from '../sizer/assess.js';
import { currentSizing, type NodeChoices, sizingChoices, variantOf } from '../sizer/choices.js';
import { lockedPolicy, moveProblem } from './positions.js';

// Declares S for a search (A§10.8 step 2): a pure function of the baseline, the request, the bundles and the policy.

const MAX_SWITCHES = 8;
/** One job slice; the job's allowance is the same (module 08). */
const MAX_EVALUATIONS = 256;
/** Tiers per node and counts per tier that are searched. */
const TIERS = 4;
const COUNTS = 3;
/** Positions of one branch, so that listing them stays quick. */
const MAX_POSITIONS = 4096;

type Sizing = DeclaredSpace['sizing'][number];
type Omitted = DeclaredSpace['omitted'][number];
type Switch = DeclaredSpace['switches'][number];

interface Candidate {
  site: string;
  /** The node whose violation and cost rank the site. */
  nodeId: string;
  move: Move;
}

const asMove = (moveId: Move['moveId'], target: string, params: Move['params'] = {}): Move => ({
  moveId,
  targetIds: [target],
  params,
});

const text = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function spaceOf(
  baseline: EngineInput,
  bundles: Bundles,
  over: Pick<DeclaredSpace, 'switches' | 'sizing'> & Partial<DeclaredSpace>,
): DeclaredSpace {
  return {
    baseInputHash: inputHash(baseline, bundles),
    locks: [],
    omitted: [],
    limits: { maxTopologies: 256, maxEvaluations: MAX_EVALUATIONS },
    ...over,
  };
}

/** A§8.12.1: the unchanged graph against the ALB-only ingress, with every size as it is. */
function ingressPreset(
  baseline: EngineInput,
  request: SpaceRequest,
  bundles: Bundles,
): DeclaredSpace {
  const { doc } = baseline;
  const gateways = doc.nodes.filter(
    (n) => n.variant === 'apiGateway.http' || n.variant === 'apiGateway.rest',
  );
  const [gateway] = gateways;
  const sized = doc.nodes.filter((n) => Object.keys(currentSizing(n, bundles)).length > 0);
  return spaceOf(baseline, bundles, {
    switches: gateway
      ? [
          {
            switchId: `apigw_to_alb:${gateway.id}`,
            move: asMove('apigw_to_alb', gateway.id),
          },
        ]
      : [],
    sizing: [],
    locks: request.locks ?? [],
    omitted: [
      ...sized.map((n) => ({ site: n.id, reason: 'The I1 ingress space keeps every size' })),
      ...gateways
        .slice(1)
        .map((n) => ({ site: n.id, reason: 'The I1 ingress space changes one gateway' })),
      ...(gateway ? [] : [{ site: 'ingress', reason: 'The design has no API Gateway' }]),
    ],
  });
}

/** A§9.8.1: one Fargate pool, two sizes × two counts. */
function poolPreset(baseline: EngineInput, request: SpaceRequest, bundles: Bundles): DeclaredSpace {
  const [pool, ...others] = baseline.doc.nodes.filter((n) => n.variant === 'compute.fargate');
  return spaceOf(baseline, bundles, {
    switches: [],
    sizing: pool
      ? [
          {
            nodeId: pool.id,
            choices: ['compute.medium', 'compute.large'].flatMap((tier) =>
              [2, 3].map((replicas) => ({ tier, replicas })),
            ),
          },
        ]
      : [],
    locks: request.locks ?? [],
    omitted: [
      ...others.map((n) => ({ site: n.id, reason: 'The B10-01 space sizes one Fargate pool' })),
      ...(pool ? [] : [{ site: 'compute', reason: 'The design has no Fargate pool' }]),
    ],
  });
}

function moveCandidates(
  doc: ArchitectureDoc,
  result: ValidResult | null,
  policy: PolicyContext,
  bundles: Bundles,
): { candidates: Candidate[]; omitted: Omitted[] } {
  const candidates: Candidate[] = [];
  const omitted: Omitted[] = [];
  const add = (nodeId: string, move: Move): void => {
    candidates.push({ site: move.targetIds[0] ?? nodeId, nodeId, move });
  };
  const gaps = result ? eligibility(doc, result, policy, bundles).gaps : [];
  const needsZones = gaps.some(
    (g) => g.capabilityId === 'availability.high' || g.capabilityId.startsWith('durability.'),
  );
  const strong = policy.traits.includes('strong_consistency');
  for (const node of doc.nodes) {
    if (node.variant === 'apiGateway.http' || node.variant === 'apiGateway.rest')
      add(node.id, asMove('apigw_to_alb', node.id));
    if (node.variant === 'apiGateway.rest') add(node.id, asMove('apigw_rest_to_http', node.id));
    if (node.type === 'compute')
      add(node.id, asMove('swap', node.id, { target: 'serverless.lambda' }));
    if (node.type === 'rdbms') {
      add(
        node.id,
        asMove('swap', node.id, {
          target: 'nosql.dynamodb',
          ...(strong ? { readConsistency: 'strong' } : {}),
        }),
      );
      const oneZone = isAurora(node)
        ? withoutRdsDeployment(node).config['readReplicas'] === 0
        : (node.config['deployment'] ?? 'singleAz') === 'singleAz';
      if (needsZones && oneZone) add(node.id, asMove('enable_multi_az', node.id));
    }
    if (
      node.variant === 'nosql.dynamodb' &&
      (node.config['capacityMode'] ?? 'onDemand') === 'onDemand'
    )
      add(node.id, asMove('dynamo_capacity_mode', node.id, { capacityMode: 'provisioned' }));
    if (node.type === 'rdbms' || node.type === 'nosql') {
      const callers = doc.edges
        .filter((e) => e.target === node.id && e.mode === 'sync' && e.carries !== 'writes')
        .map((e) => doc.nodes.find((n) => n.id === e.source));
      if (
        doc.workload.readShare > 0 &&
        callers.length > 0 &&
        !callers.some((n) => n?.type === 'cache')
      )
        add(node.id, asMove('add_cache', node.id));
    }
    if (node.type === 'client' && !doc.nodes.some((n) => n.type === 'cdn'))
      omitted.push({
        site: node.id,
        reason: 'add_cdn: the design does not say which share of its reads is cacheable',
      });
  }
  if (doc.workload.readShare < 1)
    for (const edge of doc.edges) {
      const store = doc.nodes.find((n) => n.id === edge.target);
      const caller = doc.nodes.find((n) => n.id === edge.source);
      if (
        edge.mode === 'sync' &&
        edge.carries !== 'reads' &&
        caller?.type === 'compute' &&
        (store?.type === 'rdbms' || store?.type === 'nosql')
      )
        candidates.push({
          site: edge.id,
          nodeId: store.id,
          move: asMove('make_async_via_queue', edge.id),
        });
    }
  return { candidates, omitted };
}

/**
 * Every change that applies to this design under the policy and the locks: what the Architect's model may choose from.
 * It holds the searched switches, those past the limit of eight, and the ones only the model proposes.
 */
export function legalMoves(
  baseline: EngineInput,
  locks: readonly SearchLock[],
  bundles: Bundles,
  policy: PolicyContext,
): Move[] {
  const { doc } = baseline;
  const effective = lockedPolicy(policy, { locks: [...locks] });
  const { candidates } = moveCandidates(
    doc,
    asValid(evaluate(baseline, bundles)),
    effective,
    bundles,
  );
  const sizeLocked = new Set(effective.locks.filter((l) => l.what === 'tier').map((l) => l.nodeId));
  return [
    ...candidates.map((c) => c.move),
    ...doc.nodes.filter((n) => !sizeLocked.has(n.id)).map((n) => asMove('to_graviton', n.id)),
  ].filter(
    (move) =>
      moveProblem(doc, move, effective, bundles) === null && !isMoveError(applyMove(doc, move)),
  );
}

interface Load {
  /** Nodes past the design's headroom limit in some regime, or named by a failed check. */
  violated: ReadonlySet<string>;
  rho: ReadonlyMap<string, number>;
  cost: ReadonlyMap<string, number>;
}

function loadOf(result: ValidResult | null): Load {
  const violated = new Set<string>();
  const rho = new Map<string, number>();
  if (result) {
    const strict = result.inputs.constraints.feasibilityMode === 'healthy_only';
    for (const regime of Object.values(result.regimes))
      for (const [id, node] of Object.entries(regime.nodes)) {
        const value = node.rho === 'not_applicable' ? 0 : numeric(node.rho);
        rho.set(id, Math.max(rho.get(id) ?? 0, value));
        if (strict ? value >= 0.7 : value > 0.95) violated.add(id);
      }
    for (const check of result.verdict.checks)
      if (check.status === 'FAIL' && check.limiting) violated.add(check.limiting.nodeId);
  }
  return {
    violated,
    rho,
    cost: new Map(result?.cost.status === 'AVAILABLE' ? Object.entries(result.cost.byNode) : []),
  };
}

/** A few tiers around the current one, each with the smallest counts that carry the load and the current size. */
function sizeList(
  doc: ArchitectureDoc,
  node: NodeChoices,
  baseline: EngineInput,
  load: Load,
  bundles: Bundles,
): { choices: SizingValues[]; full: boolean } {
  const spec = doc.nodes.find((n) => n.id === node.nodeId);
  const now = spec ? currentSizing(spec, bundles) : {};
  const at = Math.max(
    0,
    node.ladders.findIndex((l) => l.tier === now.tier),
  );
  const start = Math.min(Math.max(0, at - 1), Math.max(0, node.ladders.length - TIERS));
  const tiers = node.ladders.slice(start, start + TIERS);
  const { field } = node;
  const isPool = spec !== undefined && variantOf(spec, bundles)?.archetype === 'pool.instances';
  const strict = doc.constraints.feasibilityMode === 'healthy_only';

  const choices: SizingValues[] = [];
  const add = (values: SizingValues): void => {
    if (
      !choices.some(
        (c) =>
          c.tier === values.tier && c.replicas === values.replicas && c.shards === values.shards,
      )
    )
      choices.push(values);
  };
  for (const ladder of tiers) {
    const tier = ladder.tier === undefined ? {} : { tier: ladder.tier };
    if (field === null) {
      add(tier);
      continue;
    }
    let least = ladder.counts[0] ?? 0;
    if (isPool && spec) {
      const probe = Math.max(least, now[field] ?? least);
      const resized: ArchitectureDoc = {
        ...doc,
        nodes: doc.nodes.map((n) =>
          n.id === spec.id && ladder.tier !== undefined ? { ...n, tier: ladder.tier } : n,
        ),
      };
      const { rho } = loadOf(asValid(evaluate({ ...baseline, doc: resized }, bundles)));
      const needed = Math.ceil((probe * (rho.get(spec.id) ?? 0)) / (strict ? 0.7 : 0.95));
      least = Number.isFinite(needed) ? Math.max(least, needed) : probe;
    }
    const from = Math.max(
      0,
      ladder.counts.findIndex((c) => c >= least),
    );
    for (const count of ladder.counts.slice(from, from + COUNTS)) add({ ...tier, [field]: count });
  }
  add(now);
  return {
    choices,
    full:
      tiers.length === node.ladders.length && node.ladders.every((l) => l.counts.length <= COUNTS),
  };
}

const asValid = (result: ReturnType<typeof evaluate>): ValidResult | null =>
  result.valid ? result : null;

export function declareSpace(
  baseline: EngineInput,
  request: SpaceRequest,
  bundles: Bundles,
  policy: PolicyContext,
): DeclaredSpace {
  if (request.preset === 'i1_ingress') return ingressPreset(baseline, request, bundles);
  if (request.preset === 'b10_01') return poolPreset(baseline, request, bundles);

  const { doc } = baseline;
  const locks: SearchLock[] = request.locks ?? [];
  const effective = lockedPolicy(policy, { locks });
  const result = asValid(evaluate(baseline, bundles));
  const load = loadOf(result);
  const { candidates, omitted } = moveCandidates(doc, result, effective, bundles);
  const sites = request.sites ? new Set(request.sites) : null;

  const allowed = candidates.filter(({ site, move }) => {
    if (sites && !sites.has(site)) {
      omitted.push({ site, reason: `${move.moveId}: the site was not requested` });
      return false;
    }
    const problem = moveProblem(doc, move, effective, bundles);
    if (problem) omitted.push({ site, reason: `${move.moveId}: ${problem.message}` });
    return problem === null;
  });
  const key = (c: Candidate): string => `${c.move.moveId}:${c.site}`;
  const ranked = [...allowed].sort(
    (a, b) =>
      Number(load.violated.has(b.nodeId)) - Number(load.violated.has(a.nodeId)) ||
      (load.cost.get(b.nodeId) ?? 0) - (load.cost.get(a.nodeId) ?? 0) ||
      text(key(a), key(b)),
  );
  const chosen = new Set(ranked.slice(0, MAX_SWITCHES));
  for (const c of ranked.slice(MAX_SWITCHES))
    omitted.push({
      site: c.site,
      reason: `${c.move.moveId}: at most ${MAX_SWITCHES} changes are searched together`,
    });
  // Applied in document order, so the ranking decides only what is searched.
  const switches: Switch[] = allowed
    .filter((c) => chosen.has(c))
    .map((c) => ({ switchId: key(c), move: c.move }));

  const sizing: (Sizing & { full: boolean })[] = [];
  for (const node of sizingChoices(doc, bundles, effective.locks)) {
    if (sites && !sites.has(node.nodeId)) {
      omitted.push({ site: node.nodeId, reason: 'Sizes: the site was not requested' });
      continue;
    }
    sizing.push({ nodeId: node.nodeId, ...sizeList(doc, node, baseline, load, bundles) });
  }
  // Too many combinations: the least loaded nodes keep their size, declared here and never after a timeout.
  const size = (): number => sizing.reduce((n, s) => n * s.choices.length, 1);
  while (size() > MAX_POSITIONS) {
    const [idle] = [...sizing].sort(
      (a, b) =>
        Number(load.violated.has(a.nodeId)) - Number(load.violated.has(b.nodeId)) ||
        (load.cost.get(a.nodeId) ?? 0) - (load.cost.get(b.nodeId) ?? 0) ||
        text(a.nodeId, b.nodeId),
    );
    if (!idle) break;
    sizing.splice(sizing.indexOf(idle), 1);
    omitted.push({
      site: idle.nodeId,
      reason: 'Sizes: too many combinations, so it keeps its size',
    });
  }
  for (const s of sizing)
    if (!s.full)
      omitted.push({
        site: s.nodeId,
        reason: 'Sizes: only the listed tiers and counts near the current load are searched',
      });
  for (const s of switches)
    if (['add_cache', 'make_async_via_queue', 'swap'].includes(s.move.moveId))
      omitted.push({
        site: s.move.targetIds[0] ?? '',
        reason: `${s.move.moveId}: the components it adds or changes keep one default size`,
      });
  return spaceOf(baseline, bundles, {
    switches,
    sizing: sizing.map(({ nodeId, choices }) => ({ nodeId, choices })),
    locks,
    omitted,
  });
}
