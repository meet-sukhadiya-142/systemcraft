import type {
  Archetype,
  CapacityEntry,
  DeploymentDef,
  EdgeSpec,
  LatencyEntry,
  NodeRole,
  NodeSpec,
  TierDef,
  TrafficClass,
  VariantDef,
} from '@systemcraft/domain';

// The engine's resolved, internal view of one evaluation (module 03 §2.5). Built once by `resolve`, then
// read by every later stage; nothing here is part of the public result.

export const CLASSES = ['read', 'write'] as const satisfies readonly TrafficClass[];
export type ClassMap = Record<TrafficClass, Partial<Record<TrafficClass, number>>>;
export type Routing = 'split' | 'fanout';

export interface RNode {
  id: string;
  spec: NodeSpec;
  index: number;
  variant: VariantDef;
  archetype: Archetype;
  role: NodeRole;
  tier: TierDef | undefined;
  /** Variant defaults merged with the node's config (explicit values win). */
  config: Record<string, unknown>;
  deployment: DeploymentDef | undefined;
  latency: Pick<LatencyEntry, 'lfMs' | 'lfWriteExtraMs' | 'model'>;
  capacity: CapacityEntry[];
  syncCalls: 'parallel' | 'sequential';
}

export interface REdge {
  id: string;
  spec: EdgeSpec | undefined;
  /** Index in `doc.edges`, or -1 for an implied cache-aside edge. */
  index: number;
  source: string;
  target: string;
  mode: 'sync' | 'async';
  carries: Record<TrafficClass, boolean>;
  routing: Record<TrafficClass, Routing>;
  weight: number;
  share: Record<TrafficClass, number>;
  calls: number;
  attempts: number;
  classMap: ClassMap;
  hopMs: number;
  payloadKB: number;
  implied: boolean;
}

export interface Model {
  nodes: Map<string, RNode>;
  edges: REdge[];
  /** Node IDs sorted by code unit (every map is iterated in this order). */
  nodeIds: string[];
  out: Map<string, REdge[]>;
  in: Map<string, REdge[]>;
  /** Kahn order (ID tie-break); empty when the graph has a cycle. */
  order: string[];
  assumption: (key: string, fallback: number) => number;
  usedAssumptions: Map<string, unknown>;
}

export interface Flow {
  read: number;
  write: number;
  bytes: number;
}

export interface EdgeFlow {
  /** Per class on the source side, before calls, retries and class conversion (activity witness). */
  source: Record<TrafficClass, number>;
  /** What arrives at the target, after calls, retries and class conversion. */
  read: number;
  write: number;
  bytes: number;
}

export interface Propagation {
  entryRps: number;
  seeds: Map<string, Flow>;
  nodeIn: Map<string, Flow>;
  edges: Map<string, EdgeFlow>;
  /** Cache operations per cache node: lookups, fills and write operations (A§8.5). */
  cacheOps: Map<string, { lookups: number; fills: number; writeOps: number }>;
}

export const zeroFlow = (): Flow => ({ read: 0, write: 0, bytes: 0 });

export const isSource = (node: RNode): boolean => node.archetype === 'source';
