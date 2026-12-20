import { ScenarioComputation, ScenarioSet, ValidResult } from '@systemcraft/domain';
import engineResultJson from '@systemcraft/domain/fixtures/engine-result.i1.json' with { type: 'json' };
import computationJson from '@systemcraft/domain/fixtures/scenario-computation.surge.i1.json' with { type: 'json' };
import scenarioSetJson from '@systemcraft/domain/fixtures/scenario-set.surge.i1.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';

// E1-D1-01: the engine owner's review of E3's hand-built I1 fixtures (E3-D1-05) against the ARCHITECTURE §8.12
// hand-checks. E2 and E3 build against these files until the engine produces them, so a drift fails here.
const result = ValidResult.parse(engineResultJson);
const computation = ScenarioComputation.parse(computationJson);
const scenarioSet = ScenarioSet.parse(scenarioSetJson);

function priced(r: ValidResult) {
  if (r.cost.status !== 'AVAILABLE') throw new Error('expected a priced result');
  return r.cost;
}

describe('I1 engine-result fixture (A§8.12)', () => {
  it('prices the eight A§8.12.1 lines exactly and totals 3,341,340,879 micro-USD', () => {
    const cost = priced(result);
    const apigw = cost.lines.find((line) => line.nodeId === 'gw');
    expect(apigw?.priceRefs.map((ref) => ('chartId' in ref ? ref.chartId : null))).toEqual([
      'apigw.tier1',
      'apigw.tier2',
    ]);
    const byPrice = Object.fromEntries(
      cost.lines.map((line) => [
        [...new Set(line.priceRefs.map((ref) => ref.priceId))].join('+'),
        line.microUsd,
      ]),
    );
    expect(byPrice).toEqual({
      'chart.apigw': 2_395_200_000,
      'chart.lb.medium': 45_630_000,
      'chart.compute.medium': 288_320_000,
      'chart.cache.medium': 184_540_000,
      'chart.sql.small': 47_450_000,
      'chart.sql.storage': 12_000_000,
      'aws.vpc.publicIPv4': 7_300_000,
      'aws.dataTransfer.internetOut': 360_900_879,
    });
    const sum = cost.lines.reduce((total, line) => total + line.microUsd, 0);
    const allocated = Object.values(cost.byNode).reduce(
      (total, value) => total + value,
      cost.sharedMicroUsd,
    );
    expect([cost.totalMicroUsd, sum, allocated]).toEqual([
      3_341_340_879, 3_341_340_879, 3_341_340_879,
    ]);
  });

  it('reports the A§8.12 utilisation and health per node, with PostgreSQL binding on CPU at 80%', () => {
    const nodes = result.regimes.baseline?.nodes ?? {};
    const summary = Object.fromEntries(
      ['gw', 'lb', 'app', 'cache', 'db'].map((id) => [id, [nodes[id]?.rho, nodes[id]?.health]]),
    );
    expect(summary).toEqual({
      gw: [0.1, 'healthy'],
      lb: [0.2, 'healthy'],
      app: [0.5, 'healthy'],
      cache: [0.04, 'healthy'],
      db: [0.8, 'warning'],
    });
    expect(nodes.db?.binding).toBe('cpu');
    expect(nodes.db?.waitMs).toBeCloseTo(7.1111, 4);
    expect(nodes.app?.waitMs).toBeCloseTo(1.3333, 4);
  });

  it('witnesses the read miss as the 40.45 ms critical path, writes at 39.44 ms and hits at 28.33 ms', () => {
    const latency = result.regimes.baseline?.latency;
    const totals = Object.fromEntries(
      (latency?.paths ?? []).map((path) => [path.pathId, path.totalMs]),
    );
    expect(totals['read:miss']).toBeCloseTo(40.4458, 4);
    expect(totals.write).toBeCloseTo(39.4444, 4);
    expect(totals['read:hit']).toBeCloseTo(28.3347, 4);
    expect(latency?.e2eMs).toBe(totals['read:miss']);
    expect(latency?.criticalPath).toEqual(['gw', 'lb', 'app', 'cache', 'db']);
    expect(latency?.hitWeightedMs).toBeCloseTo(31.36, 2);
  });

  it('breaks at 1,187.5 RPS on PostgreSQL CPU with saturation at 1,250 RPS', () => {
    expect(result.ceilings).toMatchObject({
      breaksAtRps: 1187.5,
      systemMaxRps: 1250,
      breaksAtNodeId: 'db',
      breaksAtDimension: 'cpu',
    });
  });

  it('is INFEASIBLE at 1× because the budget fails while throughput and latency pass', () => {
    const statuses = result.verdict.checks.map((check) => `${check.check}:${check.status}`);
    expect(result.verdict.overall).toBe('INFEASIBLE');
    expect(statuses).toEqual(
      expect.arrayContaining(['throughput:PASS', 'latency:PASS', 'budget:FAIL']),
    );
  });

  it('carries one baseline timeline interval and the db rho derivation', () => {
    expect(result.timeline?.entry).toEqual([
      {
        startSec: 0,
        endSec: 2_628_000,
        regime: 'baseline',
        offeredRps: 1000,
        admittedRps: 1000,
        shedRps: 0,
      },
    ]);
    expect(result.derivations['/regimes/baseline/nodes/db/rho']?.value).toBe(0.8);
  });
});

describe('I1 surge fixtures (A§8.12 at 3× sustained)', () => {
  it('keeps option A identical to the 1× engine result', () => {
    const optionA = computation.options.find((option) => option.optionKey === 'A');
    expect(optionA?.kind).toBe('baseline');
    expect(optionA?.inputHash).toBe(result.inputHash);
    expect(optionA?.result).toEqual(result);
  });

  it('makes App (1.50) and PostgreSQL (2.40) the new critical bottlenecks, unstable and INFEASIBLE at 3×', () => {
    const optionB = computation.options.find((option) => option.optionKey === 'B');
    if (optionB?.result?.valid !== true) throw new Error('expected a valid stressed result');
    const nodes = optionB.result.regimes.baseline?.nodes ?? {};
    expect([
      nodes.app?.rho,
      nodes.app?.health,
      nodes.db?.rho,
      nodes.db?.health,
      nodes.lb?.rho,
    ]).toEqual([1.5, 'critical', 2.4, 'critical', 0.6]);
    expect(optionB.result.regimes.baseline?.latency.e2eMs).toBe('unstable');
    expect(optionB.result.verdict.overall).toBe('INFEASIBLE');
    expect(priced(optionB.result).totalMicroUsd).toBe(8_793_542_637);
    expect(computation.surge?.newBottlenecks.map((b) => [b.nodeId, b.to])).toEqual([
      ['app', 'critical'],
      ['db', 'critical'],
    ]);
  });

  it('stores the same options and outcome in the scenario set record', () => {
    expect(scenarioSet.options.map((option) => [option.optionId, option.inputHash])).toEqual(
      computation.options.map((option) => [option.optionKey, option.inputHash]),
    );
    expect(scenarioSet.comparison?.outcome).toBe(computation.comparison.outcome);
  });
});
