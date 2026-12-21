import { resolveEdgeRule } from '@systemcraft/catalog';
import {
  edgeId,
  LABEL_MAX_CODE_POINTS,
  sanitiseLabel,
  SLUG_MAX_LENGTH,
  type CatalogFamily,
  type CatalogResponse,
  type CatalogVariant,
  type EdgeRule,
  type EdgeSpec,
  type NodeSpec,
} from '@systemcraft/domain';
import type { DocMaps, Position } from '../store/toDoc';

// E2-D1-03 connect rules: a new edge takes the default mode of the first matching edge rule (resolveEdgeRule), or
// sync with no rule; its ID comes only from edgeId(). A pair or mode the rule does not allow still connects and shows
// E_EDGE_PAIR on the edge: validation never blocks editing (A§6.2). Self-connections are rejected.

export type CatalogIndex = {
  variants: ReadonlyMap<string, CatalogVariant>;
  families: ReadonlyMap<string, CatalogFamily>;
  edgeRules: EdgeRule[];
  catalog: CatalogResponse;
};

const indexes = new WeakMap<CatalogResponse, CatalogIndex>();

export function indexCatalog(catalog: CatalogResponse): CatalogIndex {
  let index = indexes.get(catalog);
  if (index === undefined) {
    index = {
      variants: new Map(catalog.variants.map((variant) => [variant.id, variant])),
      families: new Map(catalog.families.map((family) => [family.id, family])),
      edgeRules: catalog.edgeRules,
      catalog,
    };
    indexes.set(catalog, index);
  }
  return index;
}

export type ConnectPlan =
  { ok: true; edge: EdgeSpec } | { ok: false; reason: 'self' | 'missing-node'; message: string };

export function planConnection(
  doc: DocMaps,
  catalog: CatalogIndex,
  source: string,
  target: string,
): ConnectPlan {
  if (source === target) {
    return { ok: false, reason: 'self', message: 'A component cannot connect to itself.' };
  }
  const from = doc.nodesById[source];
  const to = doc.nodesById[target];
  if (from === undefined || to === undefined) {
    return {
      ok: false,
      reason: 'missing-node',
      message: 'Both ends must be components on the canvas.',
    };
  }
  const fromVariant = catalog.variants.get(from.variant);
  const toVariant = catalog.variants.get(to.variant);
  const verdict =
    fromVariant && toVariant ? resolveEdgeRule(catalog.edgeRules, fromVariant, toVariant) : null;
  return {
    ok: true,
    edge: {
      id: edgeId(source, target, new Set(doc.edgeOrder)),
      source,
      target,
      mode: verdict?.ok === true ? verdict.defaultMode : 'sync',
      carries: 'auto',
    },
  };
}

export type EdgeIssue = { code: 'E_EDGE_PAIR'; message: string };

/** The E_EDGE_PAIR issue of an edge, through the same first-match resolver as the engine (V3). */
export function edgeIssues(edge: EdgeSpec, doc: DocMaps, catalog: CatalogIndex): EdgeIssue[] {
  const from = doc.nodesById[edge.source];
  const to = doc.nodesById[edge.target];
  const fromVariant = from && catalog.variants.get(from.variant);
  const toVariant = to && catalog.variants.get(to.variant);
  if (fromVariant === undefined || toVariant === undefined) {
    return [];
  }
  const verdict = resolveEdgeRule(catalog.edgeRules, fromVariant, toVariant, edge.mode);
  if (verdict.ok) {
    return [];
  }
  const pair = `${fromVariant.label} → ${toVariant.label}`;
  return [
    {
      code: 'E_EDGE_PAIR',
      message:
        verdict.allowedModes.length === 0
          ? `No edge rule allows ${pair}`
          : `${pair} allows only ${verdict.allowedModes.join(' or ')} edges`,
    },
  ];
}

/** Short, readable node slugs (I1 uses gw, lb, app, cache, db); unknown families fall back to a slug of the family. */
const NODE_ID_BASES: Record<string, string> = {
  client: 'client',
  cdn: 'cdn',
  apiGateway: 'gw',
  loadBalancer: 'lb',
  compute: 'app',
  serverless: 'fn',
  worker: 'worker',
  cache: 'cache',
  rdbms: 'db',
  nosql: 'nosql',
  objectStorage: 'bucket',
  queue: 'queue',
  external: 'ext',
};

function slugBase(family: string): string {
  const slug = family
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[^a-z]+/, '');
  return (slug || 'node').slice(0, SLUG_MAX_LENGTH);
}

export function newNodeId(family: string, taken: ReadonlySet<string>): string {
  const base = NODE_ID_BASES[family] ?? slugBase(family);
  if (!taken.has(base)) {
    return base;
  }
  for (let n = 2; ; n += 1) {
    const suffix = String(n);
    const id = `${base.slice(0, SLUG_MAX_LENGTH - suffix.length)}${suffix}`;
    if (!taken.has(id)) {
      return id;
    }
  }
}

function truncateLabel(text: string): string {
  return [...text].slice(0, LABEL_MAX_CODE_POINTS).join('');
}

/** A node with the variant's defaults and default tier (E2-D1-04). */
export function newNodeSpec(
  variant: CatalogVariant,
  family: CatalogFamily | undefined,
  taken: ReadonlySet<string>,
): NodeSpec {
  const id = newNodeId(variant.family, taken);
  const node: NodeSpec = {
    id,
    type: variant.family,
    variant: variant.id,
    label: truncateLabel(sanitiseLabel(family?.label ?? variant.label)) || id,
    config: structuredClone(variant.defaults),
  };
  if (variant.defaultTier !== undefined) {
    node.tier = variant.defaultTier;
  }
  return node;
}

/** Where keyboard placement puts the next node: a grid that fills row by row. */
export function nextFreePosition(doc: DocMaps): Position {
  const count = doc.nodeOrder.length;
  return { x: 80 + (count % 4) * 260, y: 80 + Math.floor(count / 4) * 170 };
}

export type ReplicaControl = { value: number; min: number; max: number };

/** Inline −/+ replicas when the variant's config schema has an integer `replicas` (COMPONENT-TAXONOMY). */
export function replicaControl(
  node: NodeSpec,
  variant: CatalogVariant | undefined,
): ReplicaControl | null {
  const properties = variant?.configSchema['properties'];
  const schema =
    typeof properties === 'object' && properties !== null
      ? (properties as Record<string, unknown>)['replicas']
      : undefined;
  if (typeof schema !== 'object' || schema === null) {
    return null;
  }
  const { minimum, maximum } = schema as { minimum?: unknown; maximum?: unknown };
  const configured = node.config['replicas'] ?? variant?.defaults['replicas'];
  const min = typeof minimum === 'number' ? minimum : 1;
  return {
    value: typeof configured === 'number' ? configured : min,
    min,
    max: typeof maximum === 'number' ? maximum : Number.MAX_SAFE_INTEGER,
  };
}
