import type { ArchitectureDoc, EngineInput } from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import { describe, expect, it } from 'vitest';
import { planFailures, survives } from '../src/index.js';
import { basisOf, bundles, copy, i1 } from './helpers.js';

// The N+1 sweep (SCN-08, A§9.5, product case 49).

const plan = (input: EngineInput) => {
  const found = planFailures(input, bundles);
  if (!found) throw new Error('the design does not validate');
  return found;
};
const sweep = (doc: ArchitectureDoc, multiplier = 1) =>
  plan(basisOf(doc, multiplier).input).rows.map((row) => {
    const result = evaluate(row.input, bundles);
    if (!result.valid) throw new Error(JSON.stringify(result.issues));
    return { ...row, result, survives: survives(result) };
  });
const node = (doc: ArchitectureDoc, id: string) => doc.nodes.find((n) => n.id === id)!;

describe('N+1 sweep', () => {
  it('49 at 1×: I1 survives losing a task despite its budget failure, and not its database', () => {
    const rows = sweep(i1());
    expect(rows.map((r) => [r.nodeId, r.op, r.survives])).toEqual([
      ['app', 'replicas_minus_one', true],
      ['db', 'primary_failure', false],
    ]);
    expect(rows[0]?.result.verdict.overall).toBe('INFEASIBLE');
  });

  it('49 at 3×: every row runs at 3,000 RPS and starts from the untouched design', () => {
    const doc = i1();
    const before = copy(doc);
    const rows = sweep(doc, 3);
    expect(rows.map((r) => r.result.regimes.baseline?.entryRps.offered)).toEqual([3000, 3000]);
    // The database row still has all four tasks: losses do not add up.
    expect(rows[1]?.result.regimes.baseline?.nodes['app']?.capacity['cpu']).toBe(2000);
    expect(doc).toEqual(before);
  });

  it('includes a singleton, which cannot survive, and a standby, which can', () => {
    const doc = i1();
    node(doc, 'app').config['replicas'] = 1;
    node(doc, 'db').config['deployment'] = 'multiAzInstance';
    doc.workload.rps = 300;
    expect(sweep(doc).map((r) => r.survives)).toEqual([false, true]);
  });

  it('names what it does not cover instead of passing it', () => {
    const doc = i1();
    node(doc, 'app').policies = { autoscaling: { min: 2, max: 10, target: 0.7 } };
    const { rows, unsupported } = plan({ doc });
    expect(rows.map((r) => r.nodeId)).toEqual(['db']);
    expect(unsupported.map((u) => u.nodeId)).toEqual(['app', 'cache']);
    expect(unsupported[0]?.reason).toMatch(/scales automatically/);
  });

  it('has no eligible tiers in an idle design', () => {
    const doc = i1();
    doc.workload.rps = 0;
    const { rows, unsupported, targets } = plan({ doc });
    expect(rows).toEqual([]);
    expect(unsupported).toEqual([]);
    expect(targets.every((t) => t.unavailable !== null)).toBe(true);
  });

  it('plans nothing for a design that does not validate', () => {
    const doc = i1();
    doc.workload.readShare = 2;
    expect(planFailures({ doc }, bundles)).toBeNull();
  });
});
