import type { PredicateOutcome } from '@systemcraft/domain';
import type { DesignGraph, GEdge, GNode } from '../graph.js';

// Builders for PredicateOutcome (CONTRACTS §3.6): evidence is de-duplicated and sorted, so the same design always
// yields the same outcome bytes.

export class Evidence {
  private readonly nodes = new Set<string>();
  private readonly edges = new Set<string>();
  private readonly pointers = new Set<string>();

  node(...nodes: (GNode | undefined)[]): this {
    for (const n of nodes) if (n) this.nodes.add(n.id);
    return this;
  }
  edge(...edges: (GEdge | undefined)[]): this {
    for (const e of edges) if (e) this.edges.add(e.id);
    return this;
  }
  pointer(...pointers: string[]): this {
    for (const p of pointers) this.pointers.add(p);
    return this;
  }
  path(g: DesignGraph, trail: readonly GEdge[]): this {
    for (const e of trail) {
      this.edge(e);
      this.node(g.node(e.source), g.node(e.target));
    }
    return this;
  }
  merge(outcome: PredicateOutcome): this {
    for (const id of outcome.evidence.nodeIds) this.nodes.add(id);
    for (const id of outcome.evidence.edgeIds) this.edges.add(id);
    for (const p of outcome.evidence.pointers) this.pointers.add(p);
    return this;
  }
  toJSON(): PredicateOutcome['evidence'] {
    const sorted = (s: Set<string>) => [...s].sort();
    return {
      nodeIds: sorted(this.nodes),
      edgeIds: sorted(this.edges),
      pointers: sorted(this.pointers),
    };
  }
}

export const pass = (
  predicateId: string,
  evidence: Evidence,
  reason?: string,
): PredicateOutcome => ({
  predicateId,
  status: 'pass',
  evidence: evidence.toJSON(),
  ...(reason ? { reason } : {}),
});

export const fail = (
  predicateId: string,
  evidence: Evidence,
  reason: string,
): PredicateOutcome => ({
  predicateId,
  status: 'fail',
  evidence: evidence.toJSON(),
  reason,
});

export const notApplicable = (predicateId: string, reason: string): PredicateOutcome => ({
  predicateId,
  status: 'not_applicable',
  evidence: new Evidence().toJSON(),
  reason,
});

/** Several outcomes that must all hold: the first failure names the reason, evidence is pooled. */
export function all(predicateId: string, outcomes: PredicateOutcome[]): PredicateOutcome {
  const evidence = new Evidence();
  for (const o of outcomes) evidence.merge(o);
  const failed = outcomes.filter((o) => o.status === 'fail');
  if (failed.length > 0) {
    return fail(predicateId, evidence, failed.map((o) => o.reason ?? o.predicateId).join('; '));
  }
  if (outcomes.every((o) => o.status === 'not_applicable')) {
    return notApplicable(predicateId, outcomes.map((o) => o.reason ?? '').join('; '));
  }
  return pass(predicateId, evidence);
}
