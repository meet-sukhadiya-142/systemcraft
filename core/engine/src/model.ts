import type {
  Archetype,
  CapacityEntry,
  DeploymentDef,
  EdgeSpec,
  GroupSpec,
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
  /** Set by a failure test (A§9.4); read by serving capacity and latency, never by cost. */
  fault?: NodeFault;
}

export interface NodeFault {
  /** Serving units lost: one, every unit, or the fullest of `zones` balanced zones. */
  loss?: 'one' | 'all' | { zones: number };
  primary?: 'lost' | 'promoted';
  /** The unloaded latency is multiplied by this. */
  slowdown?: number;
}

/**
 * How engine messages name a component: its catalog type and ID, never the user's label, so renaming a
 * component cannot change the result hash (A§2.8 B7).
 */
export const nameOf = (node: Pick<RNode, 'id' | 'variant'>): string =>
  `${node.variant.label} (${node.id})`;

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
  /** Items the caller collects into one file; 1 into anything but object storage. */
  itemsPerFile: number;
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
  /** The workload batch, when the design has one. */
  batch?: BatchSpec;
  /** Asynchronous completion target S_a in seconds (A§8.6). */
  asyncTargetSec: number;
  /** Boundary frames (region, AZ, VPC, cell); edges that cross AZ or Region frames bill transfer (D-47). */
  groups: GroupSpec[];
}

export interface Flow {
  read: number;
  write: number;
  bytes: number;
  /** The part of `bytes` that writes carry: a store may bill reads and writes by their own size. */
  writeBytes: number;
}

export interface EdgeFlow {
  /** Per class on the source side, before calls, retries and class conversion (activity witness). */
  source: Record<TrafficClass, number>;
  /** What arrives at the target, after calls, retries and class conversion. */
  read: number;
  write: number;
  bytes: number;
}

/** Workload batch (A§8.4 batch inputs): V records in a window W, optionally grouped into files. */
export interface BatchSpec {
  records: number;
  windowSec: number;
  runsPerMonth: number;
  recordsPerFile?: number;
}

export interface Propagation {
  entryRps: number;
  /** The unit or zero pass used for ceilings: autoscaled pools are read at their maximum. */
  unit: boolean;
  /** The batch flows active in this pass, if any. */
  batch?: BatchSpec;
  seeds: Map<string, Flow>;
  nodeIn: Map<string, Flow>;
  edges: Map<string, EdgeFlow>;
  /** Cache operations per cache node: lookups, fills and write operations (A§8.5). */
  cacheOps: Map<string, { lookups: number; fills: number; writeOps: number }>;
  /** Limiter admission per limiter node: offered and admitted requests/s (A§8.4). */
  limiters: Map<string, { offered: number; admitted: number }>;
}

export const zeroFlow = (): Flow => ({ read: 0, write: 0, bytes: 0, writeBytes: 0 });

/** Any traffic origin: clients, schedules and batch sources. */
export const isSource = (node: RNode): boolean => node.archetype.startsWith('source');

/** A client: the request entries whose shares split the entry rate and whose paths give e2e latency. */
export const isClient = (node: RNode): boolean => node.archetype === 'source';

/** A processing buffer (queue or stream) rather than a dead-letter store. */
export const isDeadLetter = (node: RNode): boolean => node.config['role'] === 'deadLetter';
