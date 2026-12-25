import {
  type ArchitectureDoc,
  type Bundles,
  isMoveError,
  type Move,
  type NodeSpec,
  type PolicyContext,
  standInOf,
} from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import { omit, replaceNode } from './moves/edit.js';
import { applyMove } from './moves/apply-move.js';
import { legalMoves } from './space/declare.js';

// AIA-11: the changes code may try by itself on a draft that is over its budget. Each keeps what the design does and
// how callers use it. Left out on purpose: a queue in front of a write (the caller no longer gets its answer) and a
// relational database turned into a key-value one (another data model). Those are for a person to choose.

const SAFE: ReadonlySet<Move['moveId']> = new Set([
  'apigw_to_alb',
  'apigw_rest_to_http',
  'to_graviton',
  'dynamo_capacity_mode',
  'add_cache',
]);
/** Booked capacity follows the load within minutes, so a sharper peak than this would be throttled before it does. */
const SLOW_PEAK = { multiplier: 3, durationSec: 3600 };
const steady = ({ workload: { peak } }: ArchitectureDoc): boolean =>
  peak === undefined ||
  (peak.multiplier <= SLOW_PEAK.multiplier && peak.durationSec >= SLOW_PEAK.durationSec);
const isSafe = (doc: ArchitectureDoc, move: Move): boolean => {
  if (move.moveId === 'swap') return move.params['target'] === 'serverless.lambda';
  return SAFE.has(move.moveId) && (move.moveId !== 'dynamo_capacity_mode' || steady(doc));
};

export interface Saving {
  /** For a person to read: what happens to which component. */
  change: string;
  doc: ArchitectureDoc;
}

const label = (doc: ArchitectureDoc, id: string | undefined) =>
  doc.nodes.find((n) => n.id === id)?.label ?? id ?? '';

function describe(doc: ArchitectureDoc, move: Move): string {
  const site = label(doc, move.targetIds[0]);
  switch (move.moveId) {
    case 'apigw_to_alb':
      return `${site} replaced by a load balancer`;
    case 'apigw_rest_to_http':
      return `${site} as an HTTP API`;
    case 'to_graviton':
      return `${site} on Graviton`;
    case 'dynamo_capacity_mode':
      return `${site} with provisioned capacity`;
    case 'add_cache':
      return `a cache in front of ${site}`;
    default:
      return `${site} on Lambda`;
  }
}

/**
 * DynamoDB as PostgreSQL in two zones. Only for a table nothing listens to, because PostgreSQL has no built-in change
 * stream for a function, and that no function calls directly, because each one would open its own connections.
 */
function toRelational(doc: ArchitectureDoc, node: NodeSpec, bundles: Bundles): Saving | null {
  const target = bundles.catalog.variants.find((v) => v.id === 'rdbms.postgres');
  const feeds = doc.edges.some((e) => e.source === node.id);
  const functions = doc.edges.some((e) => {
    const caller = doc.nodes.find((n) => n.id === e.source);
    return e.target === node.id && caller?.variant.endsWith('.lambda');
  });
  if (node.variant !== 'nosql.dynamodb' || !target?.defaultTier || feeds || functions) return null;
  const kept = Object.fromEntries(
    ['storageGB', 'isolation', 'tenantKey'].flatMap((k) =>
      k in node.config ? [[k, node.config[k]]] : [],
    ),
  );
  const next: NodeSpec = {
    ...omit(node, 'tier'),
    type: target.family,
    variant: target.id,
    tier: target.defaultTier,
    config: { ...target.defaults, ...kept, deployment: 'multiAzInstance' },
  };
  return { change: `${node.label} on PostgreSQL`, doc: replaceNode(doc, next) };
}

/** Every such change to this design, each on its own and not sized again yet. */
export function savings(doc: ArchitectureDoc, policy: PolicyContext, bundles: Bundles): Saving[] {
  const moved = legalMoves({ doc }, [], bundles, policy)
    .filter((move) => isSafe(doc, move))
    .flatMap((move): Saving[] => {
      const next = applyMove(doc, move);
      return isMoveError(next) ? [] : [{ change: describe(doc, move), doc: next }];
    });
  const relational = doc.nodes
    .filter((n) => !standInOf(n))
    .flatMap((n) => toRelational(doc, n, bundles) ?? []);
  return [...moved, ...relational];
}

/** What a design costs a month, or null when it is not valid or a part has no price. */
export function monthlyCost(doc: ArchitectureDoc, bundles: Bundles): number | null {
  const result = evaluate({ doc }, bundles);
  return result.valid && result.cost.status === 'AVAILABLE' ? result.cost.totalMicroUsd : null;
}
