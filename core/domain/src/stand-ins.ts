import type { VariantDef } from './schemas/catalog.js';
import type { NodeSpec, StandsFor } from './schemas/graph.js';

// D-47 left the palette with AWS components only, so what is outside the system, or was a component of its own, is
// drawn with one of them: a payment provider is an ECS (Fargate) adapter. `standsFor` says so on the node, because a
// label is never evidence. For the engine it is the real component, with one exception: a system someone else runs costs
// nothing itself, and the data sent to it is billed (A§8.9).

export interface StandIn {
  /** The component that is drawn. */
  variant: string;
  /** What the checks, the pattern cards and the model call it. */
  as: string;
  label: string;
  family: string;
  role: VariantDef['role'];
  archetype: VariantDef['archetype'];
}

export const STAND_INS: Readonly<Record<StandsFor, StandIn>> = {
  payment: {
    variant: 'compute.fargate',
    as: 'external.payment',
    label: 'Payment provider',
    family: 'external',
    role: 'sink',
    archetype: 'sink.external',
  },
  third_party: {
    variant: 'compute.fargate',
    as: 'external.api',
    label: 'Outside API',
    family: 'external',
    role: 'sink',
    archetype: 'sink.external',
  },
  schedule: {
    variant: 'client.web',
    as: 'scheduler.eventbridge',
    label: 'Schedule',
    family: 'scheduler',
    role: 'entry',
    archetype: 'source.schedule',
  },
  workflow: {
    variant: 'serverless.lambda',
    as: 'workflow.stepFunctions',
    label: 'Workflow',
    family: 'workflow',
    role: 'orchestrator',
    archetype: 'router.quota',
  },
};

/** What the node stands for, or null. A setting left behind on another component means nothing. */
export function standInOf(node: Pick<NodeSpec, 'variant' | 'standsFor'>): StandIn | null {
  const standIn = node.standsFor === undefined ? null : STAND_INS[node.standsFor];
  return standIn?.variant === node.variant ? standIn : null;
}

/** A system someone else runs: its capacity is the provider's limit, so no size of ours changes it. */
export const isOutside = (node: Pick<NodeSpec, 'variant' | 'standsFor'>): boolean =>
  standInOf(node)?.role === 'sink';

/** An SNS topic with an email subscription sends the email (D-47). */
export const sendsEmail = (node: Pick<NodeSpec, 'variant' | 'config'>): boolean =>
  node.variant === 'pubsub.sns' && Number(node.config['emailSubscribers'] ?? 0) > 0;
