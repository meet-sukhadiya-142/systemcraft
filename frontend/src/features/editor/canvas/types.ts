import type { Health, NodeSpec } from '@systemcraft/domain';
import type { Edge, Node } from '@xyflow/react';

export interface ServiceNodeData extends Record<string, unknown> {
  spec: NodeSpec;
  family: string;
  variantLabel: string;
  tierLabel: string | null;
  replicas: { value: number; min: number; max: number } | null;
  health: Health | null;
  utilisation: number | null;
  binding: string | null;
  monthlyMicroUsd: number | null;
  issues: { errors: number; warnings: number; first: string | null };
  onPath: boolean;
  dimmed: boolean;
  breaks: boolean;
}

export interface FlowEdgeData extends Record<string, unknown> {
  mode: 'sync' | 'async';
  carries: string;
  readRps: number | null;
  writeRps: number | null;
  onPath: boolean;
  dimmed: boolean;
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
export const NODE_HEIGHT = 96;
