import {
  AppError,
  type ArchitectureDoc,
  type Bundles,
  type Derivation,
  type EngineInput,
  type EngineResult,
  type Issue,
  type PriceIssue,
  type ValidResult,
} from '@systemcraft/domain';
import type { EngineModule } from '../../src/compute/engine.js';
import type { ComputePool, Evaluation } from '../../src/compute/pool.js';
import { canonicalJson, sha256Hex } from '../../src/services/hash.js';

// A deterministic stand-in for E1's engine, paired with the labelled fixture bundles (support/bundles.ts) in the few
// tests that need what the D1 data and engine lack; every other server test runs E1's engine. Its own reason to exist
// is a stored derivation: E1's engine stores none until E1-D3-03, so the derivation route's 200 path needs this one.
// A graph without nodes is invalid, the input hash ignores the document's id, name and layout, and every valid graph
// gets an unpriced result whose derivation cites the fixture catalog's capacity entry.

export const ENGINE_DOUBLE_VERSION = 'engine-fixture-d1';
export const OFFERED_POINTER = '/regimes/baseline/entryRps/offered';

function semanticOf(doc: ArchitectureDoc): object {
  return {
    nodes: doc.nodes,
    edges: doc.edges,
    groups: doc.groups ?? [],
    workload: doc.workload,
    constraints: doc.constraints,
    settings: doc.settings,
  };
}

function validate(doc: ArchitectureDoc): Issue[] {
  return doc.nodes.length === 0
    ? [
        {
          code: 'E_NO_ENTRY',
          severity: 'error',
          ruleId: 'V2',
          message: 'Add an entry node to evaluate the graph',
        },
      ]
    : [];
}

function canonicalise(input: EngineInput): { json: string; inputHash: string } {
  const json = canonicalJson({ doc: semanticOf(input.doc), scenario: input.scenario ?? null });
  return { json, inputHash: sha256Hex(json) };
}

function evaluate(input: EngineInput, bundles: Bundles): EngineResult {
  const issues = validate(input.doc);
  if (issues.length > 0) {
    return { valid: false, issues };
  }
  const { inputHash } = canonicalise(input);
  const { workload, constraints, settings } = input.doc;
  const reason: PriceIssue = {
    code: 'E_PRICE_MISSING',
    item: 'price.fixtureA',
    message: 'The fixture snapshot has no prices',
  };
  const rps = workload.rps;
  return {
    valid: true,
    inputHash,
    resultHash: sha256Hex(`result:${inputHash}`),
    versions: {
      engine: ENGINE_DOUBLE_VERSION,
      catalog: bundles.catalog.version,
      pricingSnapshot: bundles.pricing.snapshotId,
      assumptions: bundles.assumptions.version,
    },
    inputs: { workload, constraints, settings },
    regimes: {
      baseline: {
        entryRps: { offered: rps, admitted: rps, shed: 0, waiting: 0 },
        nodes: {},
        edges: {},
        queues: {},
        latency: {
          e2eMs: 1,
          readMs: 1,
          writeMs: 1,
          hitWeightedMs: 1,
          confidence: 'high',
          criticalPath: [],
          paths: [],
          criticalPathId: null,
          asyncCompletionSec: {},
        },
      },
    },
    ceilings: { systemMaxRps: 'unresolved', breaksAtRps: 'unresolved' },
    assumptionsApplied: [],
    issues: [],
    derivations: {
      [OFFERED_POINTER]: {
        formulaId: 'fixture.offered',
        expression: 'offered = rps',
        inputs: { rps, capacity: 'catalog:compute.fixtureA/rps' },
        value: rps,
      },
    },
    timeline: {
      horizonSec: 60,
      peakEverySec: null,
      recoveryOverlapsNextPeak: false,
      entry: [],
      queues: {},
    },
    cost: { status: 'UNAVAILABLE', reason },
    verdict: {
      overall: 'UNAVAILABLE',
      reason,
      checks: [{ check: 'budget', status: 'UNAVAILABLE', reason, target: 1, unit: 'microUSD' }],
    },
  };
}

function explain(result: ValidResult, pointer: string): Derivation {
  const derivation = result.derivations[pointer];
  if (derivation === undefined) {
    throw new Error(`no derivation for ${pointer}`);
  }
  return derivation;
}

export const engineDouble: EngineModule = {
  version: ENGINE_DOUBLE_VERSION,
  validate,
  canonicalise,
  evaluate,
  explain,
};

export type PoolMode = 'ok' | 'timeout' | 'crash';

/**
 * The compute pool's stand-in, not the engine's: it evaluates with the engine it is given (E1's in the server tests)
 * on the calling thread, and `mode` forces a timeout or a lost worker on demand, which the save path's pending state
 * and the run route's 503s need. The real pool and worker are tested in test/compute.
 */
export class InlineComputePool implements ComputePool {
  mode: PoolMode = 'ok';
  evaluations = 0;

  constructor(
    private readonly engine: EngineModule,
    private readonly bundles: Bundles,
  ) {}

  evaluate(input: EngineInput): Promise<Evaluation> {
    this.evaluations += 1;
    if (this.mode === 'timeout') {
      return Promise.reject(
        new AppError('E_ENGINE_TIMEOUT', 'Evaluation exceeded its time budget'),
      );
    }
    if (this.mode === 'crash') {
      return Promise.reject(new Error('worker exited'));
    }
    return Promise.resolve({ result: this.engine.evaluate(input, this.bundles), durationMs: 1 });
  }

  close(): Promise<void> {
    return Promise.resolve();
  }
}
