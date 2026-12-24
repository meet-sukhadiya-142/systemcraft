import {
  type ArchitectureDoc,
  canonicalJson,
  type ScenarioComputation,
  scenarioBasisSchema,
  scenarioComputationSchema,
} from '@systemcraft/domain';
import setFixture from '@systemcraft/domain/fixtures/api/scenario-set.surge-3x.json' with { type: 'json' };
import { applySizing } from '@systemcraft/optimizer';
import { describe, expect, it } from 'vitest';
import { surge } from '../src/index.js';
import { b3, basisOf, bundles, i1, noPolicy } from './helpers.js';

const at = (multiplier: number, doc: ArchitectureDoc = i1()) =>
  surge(basisOf(doc), { kind: 'surge', multiplier, mode: 'sustained' }, bundles, noPolicy);

const rhoOf = (set: ScenarioComputation, key: string, nodeId: string) => {
  const result = set.options.find((o) => o.optionKey === key)?.result;
  return result?.valid ? result.regimes.baseline.nodes[nodeId]?.rho : undefined;
};

describe('SCN-04 S-I1 1× → 3× → 5× → 1×', () => {
  it('makes the app and PostgreSQL critical at 3×, and the ALB at 5×', () => {
    const three = at(3);
    expect(scenarioComputationSchema.safeParse(three).error).toBeUndefined();
    expect(three.surge?.newBottlenecks).toMatchObject([
      { nodeId: 'db', from: 'warning', to: 'critical', dimension: 'cpu' },
      { nodeId: 'app', from: 'healthy', to: 'critical', rhoFrom: 0.5, rhoTo: 1.5 },
    ]);
    expect(rhoOf(three, 'B', 'db')).toBeCloseTo(2.4, 9);
    expect(three.options[1]?.notes).toEqual(['db writes alone exceed primary capacity (1.20)']);

    const five = at(5);
    expect(five.surge?.newBottlenecks.map((n) => n.nodeId)).toContain('lb');
    expect(rhoOf(five, 'A', 'lb')).toBeCloseTo(0.2, 9);
    expect(rhoOf(five, 'B', 'lb')).toBeCloseTo(1, 9);
  });

  it('returns to the original run at 1×', () => {
    const one = at(1);
    // The verified next step is listed too: I1 misses its budget at 1× as well.
    expect(one.options.map((o) => o.kind)).toEqual(['baseline', 'next_action']);
    expect(one.options[0]?.inputHash).toBe(at(3).options[0]?.inputHash);
    expect(one.surge).toMatchObject({
      newBottlenecks: [],
      survival: { status: 'found', monthlyDeltaMicroUsd: 0 },
    });
  });

  it('prices a survival design that really survives, against the original month', () => {
    const three = at(3);
    const [a, b, c] = three.options;
    const survived = c?.result?.valid ? c.result : null;
    const checks = survived?.verdict.checks.filter((x) => x.check !== 'budget') ?? [];
    expect(checks.length).toBeGreaterThan(0);
    expect(checks.every((x) => x.status === 'PASS')).toBe(true);
    const total = survived?.cost.status === 'AVAILABLE' ? survived.cost.totalMicroUsd : 0;
    expect(three.surge?.survival).toMatchObject({
      status: 'found',
      absoluteMicroUsd: total,
      monthlyDeltaMicroUsd: total - 3341340879,
    });
    expect(c?.notes).toContain('budget still exceeded');
    expect(three.comparison.outcome).toBe('no_fit');
    expect(three.comparison.eligibility.map((e) => e.optionId)).toEqual(['B', 'C']);

    // The patch reproduces the option, with the surge applied once.
    const patched = applySizing(a!.input!.doc, c!.patch!.sizing, bundles);
    expect(canonicalJson({ ...b!.input, doc: patched })).toBe(canonicalJson(c!.input));
  });

  it('still computes the committed scenario-set fixture', () => {
    const three = at(3);
    expect(three.surge).toEqual(setFixture.surge);
    expect(
      three.options.map((o) => [o.inputHash, o.result?.valid ? o.result.resultHash : null]),
    ).toEqual(setFixture.options.map((o) => [o.inputHash, o.resultHash]));
  });

  it('is pure: identical bytes on repeat, no server IDs', () => {
    const text = canonicalJson(at(3));
    expect(canonicalJson(at(3))).toBe(text);
    expect(text).not.toMatch(/(scn|run)_[a-z2-7]{16}/);
  });
});

describe('SCN-04 burst and limits', () => {
  it('keeps the usage of a burst window apart from the monthly change', () => {
    const spec = { kind: 'surge', multiplier: 3, mode: 'burst', durationSec: 900 } as const;
    const set = surge(basisOf(i1()), spec, bundles, noPolicy);
    const { windowOnlyMicroUsd, monthlyDeltaMicroUsd } = set.surge!.survival;
    expect(set.surge?.newBottlenecks.map((n) => n.nodeId)).toEqual(['db', 'app']);
    expect(windowOnlyMicroUsd).toBeGreaterThan(0);
    // 900 s of 2,628,000 s at 2,000 extra RPS is under 0.1% of the month's usage charges.
    expect(windowOnlyMicroUsd).toBeLessThan(3341340879 / 1000);
    expect(monthlyDeltaMicroUsd).toBeLessThan(at(3).surge!.survival.monthlyDeltaMicroUsd!);
  });

  it('names the figure no size can fix, and never prices it', () => {
    const set = at(1, b3());
    expect(set.surge?.survival).toMatchObject({
      status: 'not_found',
      absoluteMicroUsd: null,
      monthlyDeltaMicroUsd: null,
    });
    expect(set.options.find((o) => o.kind === 'survival')?.notes.join(' ')).toMatch(
      /gw \(\w+\) reaches 1\.12 against 0\.95 at peak: no size fixes this/,
    );
  });

  it('gives 1× one basis ID however it is written, and other loads another', () => {
    const basis = basisOf(i1());
    expect(scenarioBasisSchema.safeParse(basis).error).toBeUndefined();
    expect(basis.surge).toBeNull();
    expect(basisOf(i1(), 3).basisId).not.toBe(basis.basisId);
  });
});
