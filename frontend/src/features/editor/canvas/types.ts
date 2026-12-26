import type { Health, NodeSpec } from '@systemcraft/domain';
import type { Edge, Node } from '@xyflow/react';
import type { Ring } from '@/features/results';

export interface ServiceNodeData extends Record<string, unknown> {
  spec: NodeSpec;
  family: string;
  variantLabel: string;
  tierLabel: string | null;
  replicas: { value: number; min: number; max: number } | null;
  /** The range of an autoscaled pool, which has no fixed count. */
  scaling: { min: number; max: number } | null;
  health: Health | null;
  ring: Ring;
  /** "80% cpu · Warning" (RES-02), or null before the first result. */
  healthText: string | null;
  /** The derivation behind the ring, for "Explain this number". */
  rhoPointer: string | null;
  /** Read or write latency has no finite value. */
  unstable: boolean;
  monthlyMicroUsd: number | null;
  issues: { errors: number; warnings: number; first: string | null };
  /** Highlighted from the latency panel (focus mode). */
  onPath: boolean;
  dimmed: boolean;
  /** The component an assumption under the pointer is about. */
  spotlit: boolean;
  breaks: boolean;
  /** On the engine's critical-path or miss-path witness (RES-FR-11). */
  critical: boolean;
  miss: boolean;
  /** Health got worse than in the previous run of the same regime (RES-FR-09). */
  worsened: { from: Health; to: Health } | null;
  /** Identifies the result, so the "worse" pulse plays once per run. */
  resultKey: string | null;
  /** The metrics belong to an earlier edit: the newest one does not validate. */
  stale: boolean;
}

export interface FlowEdgeData extends Record<string, unknown> {
  mode: 'sync' | 'async';
  carries: string;
  readRps: number | null;
  writeRps: number | null;
  /** Compact operation, rate and hop delay, for example "Read · 800/s · hop 0 ms". */
  label: { short: string; full: string } | null;
  onPath: boolean;
  dimmed: boolean;
  spotlit: boolean;
  critical: boolean;
  miss: boolean;
  stale: boolean;
  problem: string | null;
}

export type ServiceNodeType = Node<ServiceNodeData, 'service'>;
export type FlowEdgeType = Edge<FlowEdgeData, 'flow'>;

export const NODE_WIDTH = 236;
/** Pixels (xyflow 13). The larger bottom keeps fitted nodes clear of the toolbar and minimap. */
export const FIT_VIEW = {
  padding: { top: 40, left: 40, right: 40, bottom: 128 },
  maxZoom: 1.1,
} as const;
export const NODE_HEIGHT = 110;
