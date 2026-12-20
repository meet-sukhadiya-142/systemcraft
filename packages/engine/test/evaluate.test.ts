import { describe, expect, it } from 'vitest';
import { ValidResult, canonicalJson, sha256Hex } from '@systemcraft/domain';
import fixture from '@systemcraft/domain/fixtures/engine-result.i1.json' with { type: 'json' };
import { ENGINE_VERSION, evaluate } from '../src/index.js';
import { bundles, i1Doc, valid } from './support.js';

// The Day 1 result contract: every stored run is a contract-valid ValidResult whose numbers were computed.

describe('evaluate', () => {
  it('returns a contract-valid result for I1, I1 at 3×, a peak workload and an idle graph', () => {
    const peak = i1Doc();
    peak.workload.peak = { multiplier: 10, durationSec: 900, perMonth: 8 };
    const idle = i1Doc();
    idle.workload.rps = 0;
    for (const input of [
      { doc: i1Doc() },
      {
        doc: i1Doc(),
        scenario: { kind: 'surge' as const, multiplier: 3, mode: 'sustained' as const },
      },
      {
        doc: i1Doc(),
        scenario: {
          kind: 'surge' as const,
          multiplier: 5,
          mode: 'burst' as const,
          durationSec: 600,
        },
      },
      { doc: peak },
      { doc: idle },
    ]) {
      const parsed = ValidResult.safeParse(JSON.parse(JSON.stringify(evaluate(input, bundles))));
      expect(parsed.error?.issues ?? []).toEqual([]);
    }
  });

  it('hashes the result as the SHA-256 of its canonical JSON without resultHash', () => {
    const { resultHash, ...rest } = valid(evaluate({ doc: i1Doc() }, bundles));
    expect(resultHash).toBe(sha256Hex(canonicalJson(rest)));
  });

  it('the Healthy-only feasibility cut is strict (< 0.70): exactly 0.70 fails throughput', () => {
    const doc = i1Doc();
    doc.constraints.feasibilityMode = 'healthy_only';
    doc.workload.rps = 875; // PostgreSQL 0.4 × 875 = 350 of 500 operations/s = 0.70
    const result = valid(evaluate({ doc }, bundles));
    expect(result.regimes.baseline.nodes.db?.health).toBe('warning');
    expect(result.verdict.checks.find((check) => check.check === 'throughput')).toMatchObject({
      status: 'FAIL',
      target: 0.7,
    });
    doc.constraints.feasibilityMode = 'no_critical';
    const relaxed = valid(evaluate({ doc }, bundles));
    expect(relaxed.verdict.checks.find((check) => check.check === 'throughput')).toMatchObject({
      status: 'PASS',
    });
  });

  it('is deterministic: the same input gives the same result bits', () => {
    expect(evaluate({ doc: i1Doc() }, bundles)).toEqual(evaluate({ doc: i1Doc() }, bundles));
  });

  it('I1 on Day 1: cost UNAVAILABLE on the first missing chart price, verdict UNAVAILABLE with operational checks passing', () => {
    const result = valid(evaluate({ doc: i1Doc() }, bundles));
    expect(result.versions.engine).toBe(ENGINE_VERSION);
    expect(result.cost).toMatchObject({
      status: 'UNAVAILABLE',
      reason: { code: 'E_PRICE_MISSING', item: 'chart.compute.medium', nodeId: 'app' },
    });
    expect(result.verdict.overall).toBe('UNAVAILABLE');
    expect(result.verdict.checks.map((check) => [check.check, check.status])).toEqual([
      ['throughput', 'PASS'],
      ['latency', 'PASS'],
      ['budget', 'UNAVAILABLE'],
    ]);
    expect(result.ceilings).toEqual({ systemMaxRps: 'unresolved', breaksAtRps: 'unresolved' });
    expect(result.derivations).toEqual({});
  });

  it('a known operational failure stays INFEASIBLE even while the budget is unavailable (Kleene, A§8.10)', () => {
    const result = valid(
      evaluate(
        { doc: i1Doc(), scenario: { kind: 'surge', multiplier: 3, mode: 'sustained' } },
        bundles,
      ),
    );
    expect(result.verdict.overall).toBe('INFEASIBLE');
  });

  it('returns invalid results with issues and never throws for an invalid graph', () => {
    const doc = i1Doc();
    doc.edges = [];
    doc.nodes = doc.nodes.filter((node) => node.id !== 'client');
    expect(evaluate({ doc }, bundles)).toMatchObject({
      valid: false,
      issues: [expect.objectContaining({ code: 'E_NO_ENTRY' })],
    });
  });

  it('refuses what-if scenarios until the failure overrides land (E1-D4-06)', () => {
    expect(() =>
      evaluate(
        {
          doc: i1Doc(),
          scenario: { kind: 'whatif', patch: { op: 'cold_cache', nodeId: 'cache' } },
        },
        bundles,
      ),
    ).toThrow(/E1-D4-06/);
  });
});

describe('E1-D1-01: the E3 I1 fixture agrees with the engine on every Day 1 stage', () => {
  it('offered load, edges, capacity, utilisation, health and latency of every node and path', () => {
    const engine = valid(evaluate({ doc: i1Doc() }, bundles)).regimes.baseline;
    const mock = ValidResult.parse(fixture).regimes.baseline;
    expect(engine.entryRps).toEqual(mock.entryRps);
    expect(engine.edges).toEqual(mock.edges);
    // Ceilings are E1-D3-02: the engine reports them 'unresolved' until then, so they are not compared.
    for (const [id, node] of Object.entries(mock.nodes)) {
      expect({ ...engine.nodes[id], ceilingEntryRps: null }, id).toEqual({
        ...node,
        ceilingEntryRps: null,
      });
    }
    expect(engine.latency).toEqual(mock.latency);
  });
});
