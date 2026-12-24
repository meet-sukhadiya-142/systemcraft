import {
  type ArchitectureDoc,
  type BasisRequest,
  hashCanonical,
  type Job,
  type NodeSpec,
} from '@systemcraft/domain';
import type { JobCandidate } from '@/features/jobs';
import { moveText } from '@/features/scenarios';
import { isApiError } from '@/shared/api/client';
import { applyJob } from './api';
import type { AssistantPort } from './store';

// AID-FR-18, AID-FR-19: what the Architect's screen says about a candidate and a changed design, and its Apply. The
// server decides; this checks the pins first, so a stale proof is named instead of refused.

const REASON: Record<JobCandidate['reasonCode'], string> = {
  FEASIBLE_BEST: 'meets every target, cheapest so far',
  FEASIBLE_NOT_BEST: 'meets every target, not the cheapest',
  FAIL_THROUGHPUT: 'cannot carry the load',
  FAIL_LATENCY: 'too slow',
  FAIL_BUDGET: 'over the budget',
  BLOCKED_REQUIREMENT: 'breaks a requirement',
  INVALID_GRAPH: 'not a valid design',
  BOUND_CAPACITY: 'skipped: cannot carry the load',
  BOUND_LATENCY: 'skipped: would be too slow',
  BOUND_COST: 'skipped: cannot be cheaper',
  DUPLICATE_HASH: 'same as an earlier design',
  UNPRICED: 'a price is missing',
  OUTSIDE_SCOPE: 'an idea outside the searched changes',
};
export const reasonText = (candidate: JobCandidate) => REASON[candidate.reasonCode];

const VARIANT: Readonly<Record<string, string>> = {
  'nosql.dynamodb': 'DynamoDB',
  'serverless.lambda': 'Lambda',
  'loadBalancer.alb': 'an Application Load Balancer',
};

/** A switch of the search (`move:component[:to]`) in words. */
export function switchText(switchId: string, labelOf: (id: string) => string): string {
  const [moveId = '', target = '', to] = switchId.split(':');
  return moveId === 'swap' && to
    ? `replace ${labelOf(target)} with ${VARIANT[to] ?? to}`
    : moveText(moveId as Parameters<typeof moveText>[0], labelOf(target));
}

export function candidateText(candidate: JobCandidate, labelOf: (id: string) => string): string {
  const parts = candidate.switchesOn.map((s) => switchText(s, labelOf));
  if (candidate.sizing.length > 0)
    parts.push(`resize ${candidate.sizing.map((s) => labelOf(s.nodeId)).join(', ')}`);
  const text = parts.join('; ');
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : 'The design as it is';
}

export interface DesignDiff {
  /** Components that are new, gone or different, by design. */
  original: ReadonlySet<string>;
  proposed: ReadonlySet<string>;
  lines: string[];
}

const same = (a: unknown, b: unknown) =>
  a === b || (a !== undefined && b !== undefined && hashCanonical(a) === hashCanonical(b));
const show = (value: unknown) =>
  value === undefined
    ? 'default'
    : typeof value === 'object'
      ? JSON.stringify(value)
      : String(value);

function changesOf(before: NodeSpec, after: NodeSpec): string[] {
  const settings = [...new Set([...Object.keys(before.config), ...Object.keys(after.config)])];
  return [
    ...(before.variant === after.variant ? [] : [`${before.variant} → ${after.variant}`]),
    ...(before.tier === after.tier ? [] : [`${show(before.tier)} → ${show(after.tier)}`]),
    ...settings.flatMap((key) =>
      same(before.config[key], after.config[key])
        ? []
        : [`${key} ${show(before.config[key])} → ${show(after.config[key])}`],
    ),
  ];
}

/** What differs between two designs, component by component and connection by connection. */
export function diffOf(before: ArchitectureDoc, after: ArchitectureDoc): DesignDiff {
  const label = (id: string) =>
    [...after.nodes, ...before.nodes].find((n) => n.id === id)?.label ?? id;
  const wire = (e: { source: string; target: string }) => `${e.source}\n${e.target}`;
  const original = new Set<string>();
  const proposed = new Set<string>();
  const lines: string[] = [];
  for (const node of before.nodes) {
    const next = after.nodes.find((n) => n.id === node.id);
    if (!next) {
      original.add(node.id);
      lines.push(`Removed: ${node.label}`);
      continue;
    }
    const changes = changesOf(node, next);
    if (changes.length === 0) continue;
    original.add(node.id);
    proposed.add(node.id);
    lines.push(`Changed: ${next.label} (${changes.join(', ')})`);
  }
  for (const node of after.nodes)
    if (!before.nodes.some((n) => n.id === node.id)) {
      proposed.add(node.id);
      lines.push(`Added: ${node.label}`);
    }
  const wires = (doc: ArchitectureDoc) => new Map(doc.edges.map((e) => [wire(e), e]));
  const [old, now] = [wires(before), wires(after)];
  const arrow = (e: { source: string; target: string }) =>
    `${label(e.source)} → ${label(e.target)}`;
  for (const [key, e] of old) if (!now.has(key)) lines.push(`Disconnected: ${arrow(e)}`);
  for (const [key, e] of now) if (!old.has(key)) lines.push(`Connected: ${arrow(e)}`);
  return { original, proposed, lines };
}

export type Stale = 'design' | 'requirement' | 'load';
export type ArchitectOutcome =
  | { status: 'applied'; previous: string }
  /** The proof is about something else than what is on screen. It is never applied anyway. */
  | { status: 'stale'; changed: Stale[] }
  | { status: 'failed'; message: string };

const FIELD: Readonly<Record<string, Stale>> = {
  '/expectedHeadVersionId': 'design',
  '/requirementRev': 'requirement',
  '/basis': 'load',
};

export async function applyArchitect(
  job: Job,
  requirementRev: number | null,
  port: AssistantPort,
): Promise<ArchitectOutcome> {
  const head = await port.save();
  if (!head)
    return { status: 'failed', message: 'Your latest edits could not be saved yet. Try again.' };
  // A proof holds for the load it was made at, so the load on screen has to be the same one.
  const basis: BasisRequest | null = job.basis && {
    ...port.basis(head),
    versionId: job.basis.versionId,
  };
  const changed: Stale[] = [
    ...(head === job.destinationHeadVersionId ? [] : ['design' as const]),
    ...(requirementRev === job.requirementRev ? [] : ['requirement' as const]),
    ...(hashCanonical(basis) === hashCanonical(job.basis) ? [] : ['load' as const]),
  ];
  if (changed.length > 0) return { status: 'stale', changed };
  const revision = port.revision();
  try {
    const { versionId } = await applyJob(job.jobId, {
      expectedHeadVersionId: head,
      requirementRev,
      clientRev: revision,
      dirty: false,
      ...(basis ? { basis } : {}),
    });
    await port.adopt(versionId, revision);
    return { status: 'applied', previous: head };
  } catch (error) {
    if (isApiError(error, 'E_PROOF_STALE')) {
      const fields = error.details.flatMap(({ field }) => FIELD[field ?? ''] ?? []);
      return { status: 'stale', changed: fields.length > 0 ? fields : ['design'] };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : 'The design could not be applied.',
    };
  }
}
