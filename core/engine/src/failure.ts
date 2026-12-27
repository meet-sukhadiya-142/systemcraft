import {
  type ArchitectureDoc,
  isAurora,
  type Issue,
  type ScenarioSpec,
  type WhatIfPatch,
} from '@systemcraft/domain';
import { type Model, nameOf, type RNode } from './model.js';
import { propagate } from './propagate.js';
import type { RegimePlan } from './regimes.js';

// The five failure tests (module 12 SCN-08, A§9.4). A failure test marks resolved nodes with a fault that only the
// serving-capacity and latency formulas read. Sizing and billing keep reading the provisioned configuration, so a
// lost instance is still paid for and nothing is resized.

/** The hit ratio a cold cache is capped at (A§9.4 [A]). */
export const COLD_HIT_RATIO = 0.2;
/** A slowed dependency answers in this multiple of its unloaded latency (A§9.4 [A]). */
export const SLOWDOWN_FACTOR = 5;

type WhatIf = Extract<ScenarioSpec, { kind: 'whatif' }>;

/** One form per input: a sustained 1× surge inside a failure test changes nothing, so it is dropped before hashing. */
export function normaliseScenario(scenario: ScenarioSpec | undefined): ScenarioSpec | undefined {
  if (scenario?.kind !== 'whatif' || !scenario.surge) return scenario;
  const { surge } = scenario;
  return surge.multiplier === 1 && surge.mode === 'sustained'
    ? { kind: 'whatif', patch: scenario.patch }
    : scenario;
}

export type TargetedFailure = Exclude<WhatIfPatch['op'], 'az_loss'>;

/** The kind of component each failure test is for, and what to say about any other. */
const KINDS: Record<TargetedFailure, { fits: (node: RNode) => boolean; otherwise: string }> = {
  replicas_minus_one: {
    fits: (n) => n.archetype === 'pool.instances' && n.role === 'compute',
    otherwise: 'only a compute or worker pool can lose an instance',
  },
  cold_cache: {
    fits: (n) => n.archetype === 'cache.distributed',
    otherwise: 'only a cache can go cold',
  },
  primary_failure: {
    fits: (n) => n.archetype === 'store.primaryReplica',
    otherwise: 'only a relational database has a primary to lose',
  },
  dependency_slowdown: {
    fits: (n) => n.role === 'store' || n.role === 'sink',
    otherwise: 'only a store or an external service can slow down',
  },
};

/** Why a component of the right kind still cannot take the test, or null when it can. */
function unavailable(
  op: TargetedFailure,
  node: RNode,
  loaded: ReadonlySet<string>,
): { reason: string; field: 'op' | 'nodeId' } | null {
  if (op === 'replicas_minus_one' && node.spec.policies?.autoscaling)
    return { reason: 'an autoscaled pool has no fixed instance to lose', field: 'op' };
  return loaded.has(node.id)
    ? null
    : { reason: 'it has no traffic, so its failure would show nothing', field: 'nodeId' };
}

export interface FailureTarget {
  op: TargetedFailure;
  nodeId: string;
  /** Null when the test can run on this component. */
  unavailable: string | null;
}

/** Every component each failure test is meant for, in node order, with why some cannot take it. */
export function targetsOf(model: Model, loaded: ReadonlySet<string>): FailureTarget[] {
  return (Object.keys(KINDS) as TargetedFailure[]).flatMap((op) =>
    model.nodeIds.flatMap((nodeId) => {
      const node = model.nodes.get(nodeId);
      return node && KINDS[op].fits(node)
        ? [{ op, nodeId, unavailable: unavailable(op, node, loaded)?.reason ?? null }]
        : [];
    }),
  );
}

/** Nodes with traffic in the busiest regime, before the fault. */
export function loadedNodes(model: Model, doc: ArchitectureDoc, plan: RegimePlan): Set<string> {
  const rps = plan.regimes.reduce((max, regime) => Math.max(max, regime.rps), 0);
  const { readShare, payloadKB } = doc.workload;
  const flow = propagate(model, rps, readShare, payloadKB, { clampLimiters: true, batch: true });
  return new Set(
    model.nodeIds.filter((id) => {
      const inflow = flow.nodeIn.get(id);
      return inflow !== undefined && inflow.read + inflow.write > 0;
    }),
  );
}

const reject = (field: string, message: string, nodeId?: string): Issue => ({
  code: 'E_CONFIG_RANGE',
  severity: 'error',
  message,
  field: `/scenario/patch/${field}`,
  ...(nodeId === undefined ? {} : { nodeId }),
});

const effect = (message: string, node?: RNode): Issue => ({
  code: 'I_FAILURE_EFFECT',
  severity: 'info',
  message: node ? `${nameOf(node)}: ${message}` : message,
  ...(node ? { nodeId: node.id } : {}),
});

const count = (node: RNode, key: string, fallback: number): number => {
  const value = node.config[key];
  return typeof value === 'number' ? value : fallback;
};

/** Units still serving after a node's fault: `n − 1`, `n − ⌈n ÷ z⌉` or none (A§9.4). */
export function surviving(node: RNode, provisioned: number): number {
  const loss = node.fault?.loss;
  if (loss === undefined) return provisioned;
  if (loss === 'all') return 0;
  if (loss === 'one') return Math.max(0, provisioned - 1);
  return Math.max(0, provisioned - Math.ceil(provisioned / loss.zones));
}

const multiAz = (node: RNode): boolean => (node.deployment?.physicalInstancesPerNode ?? 1) > 1;

/** An Aurora cluster goes on as long as one of its servers is left: a reader takes over from the writer. */
function failWriter(node: RNode): Issue {
  const readers = count(node, 'readReplicas', 0);
  const left = node.fault?.loss ? surviving(node, 1 + readers) : readers;
  node.fault = { ...node.fault, primary: left > 0 ? 'promoted' : 'lost' };
  return effect(
    left > 0
      ? `a reader is promoted to writer and leaves the read pool: ${left - 1} of ${readers} readers remain`
      : 'the only server of the cluster is lost, so writes stop',
    node,
  );
}

function failPrimary(node: RNode): Issue {
  if (isAurora(node.spec)) return failWriter(node);
  const promoted = multiAz(node);
  node.fault = { ...node.fault, primary: promoted ? 'promoted' : 'lost' };
  if (!promoted) {
    const replicas = count(node, 'readReplicas', 0) > 0 ? '. Read replicas are not standbys' : '';
    return effect(`the only primary is lost, so writes stop${replicas}`, node);
  }
  return effect(
    (node.deployment?.readableInstancesPerNode ?? 1) > 1
      ? 'a standby of equal capacity is promoted to primary and leaves the read pool'
      : 'the standby of equal capacity is promoted to primary',
    node,
  );
}

/** Zone loss on one node; undefined for regional managed services, whose quotas do not change. */
function failZone(node: RNode, zones: number): Issue | undefined {
  if (node.archetype === 'store.primaryReplica') {
    node.fault = { loss: { zones } };
    const replicas = count(node, 'readReplicas', 0);
    const issue = failPrimary(node);
    return replicas > 0 && !isAurora(node.spec)
      ? {
          ...issue,
          message: `${issue.message}. ${surviving(node, replicas)} of ${replicas} read replicas remain`,
        }
      : issue;
  }
  if (node.archetype === 'cache.distributed' && node.variant.elasticity === 'fixed') {
    node.fault = { loss: { zones } };
    const copies = 1 + count(node, 'replicasPerShard', 0);
    return effect(
      surviving(node, copies) > 0
        ? `${surviving(node, copies)} of ${copies} nodes per shard remain and serve every key`
        : 'every copy of its data was in the lost zone',
      node,
    );
  }
  if (node.archetype === 'pool.instances') {
    if (node.role === 'store') {
      node.fault = { loss: 'all' };
      return effect('the single-zone store was in the lost zone', node);
    }
    node.fault = { loss: { zones } };
    if (node.spec.policies?.autoscaling)
      return effect('the instances of the lost zone stop serving; none are added back', node);
    const n = count(node, 'replicas', 1);
    return effect(`${surviving(node, n)} of ${n} instances remain`, node);
  }
  if (typeof node.config['brokers'] === 'number') {
    node.fault = { loss: { zones } };
    const n = node.config['brokers'];
    return effect(`${surviving(node, n)} of ${n} brokers remain`, node);
  }
  return undefined;
}

/**
 * Marks the model with the scenario's fault and returns what it does, one message per affected tier. A target that is
 * missing, idle or of the wrong kind returns an error on the scenario field instead; a healthy result is never
 * passed off as a failure test.
 */
export function applyFailure(
  model: Model,
  doc: ArchitectureDoc,
  scenario: WhatIf,
  plan: RegimePlan,
): Issue[] {
  const { patch } = scenario;
  const loaded = loadedNodes(model, doc, plan);
  if (patch.op === 'az_loss') {
    const zones = doc.settings.availabilityZones;
    const effects: Issue[] = [
      effect(
        `Placement is assumed: instances are balanced over ${zones} zone${zones === 1 ? '' : 's'}, the fullest zone is lost, and single-zone databases were in it. Regional services keep their quotas`,
      ),
    ];
    for (const id of model.nodeIds) {
      const node = model.nodes.get(id);
      const issue = node && failZone(node, zones);
      if (issue && loaded.has(id)) effects.push(issue);
    }
    return effects;
  }

  const node = model.nodes.get(patch.nodeId);
  if (!node) return [reject('nodeId', `There is no component "${patch.nodeId}"`)];
  const kind = KINDS[patch.op];
  if (!kind.fits(node)) return [reject('op', `${nameOf(node)}: ${kind.otherwise}`, node.id)];
  const blocked = unavailable(patch.op, node, loaded);
  if (blocked) return [reject(blocked.field, `${nameOf(node)}: ${blocked.reason}`, node.id)];

  switch (patch.op) {
    case 'replicas_minus_one': {
      node.fault = { loss: 'one' };
      const n = count(node, 'replicas', 1);
      return [
        effect(
          n === 1
            ? 'the only instance is lost, so it stops serving'
            : `${n - 1} of ${n} instances serve; all ${n} are still billed`,
          node,
        ),
      ];
    }
    case 'cold_cache': {
      const before = count(node, 'hitRatio', 0);
      const hitRatio = Math.min(before, COLD_HIT_RATIO);
      node.config = { ...node.config, hitRatio };
      return [
        effect(
          hitRatio < before
            ? `the hit ratio falls from ${before} to ${hitRatio}`
            : `the hit ratio is already ${before}, so nothing changes`,
          node,
        ),
      ];
    }
    case 'primary_failure':
      return [failPrimary(node)];
    case 'dependency_slowdown':
      node.fault = { slowdown: SLOWDOWN_FACTOR };
      return [effect(`answers in ${SLOWDOWN_FACTOR} times its unloaded latency`, node)];
  }
}
