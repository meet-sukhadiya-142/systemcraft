import i1Doc from '@systemcraft/domain/fixtures/doc.i1.json' with { type: 'json' };
import i1Result from '@systemcraft/domain/fixtures/engine-result.i1.json' with { type: 'json' };
import {
  ArchitectureDoc,
  ValidResult,
  canonicalJson,
  sha256Hex,
  type Bundles,
  type EngineInput,
  type EngineResult,
  type Issue,
} from '@systemcraft/domain';

// Module 01's stand-in for the calculation engine (module 03), the "I1 fixture result" of module 01 §1.7. It evaluates
// exactly one input, the committed I1 sample (core/domain/fixtures/doc.i1.json), by returning the hand-checked ENG-02
// fixture result (PostgreSQL at rho 0.8, Warning; eight priced lines totalling 3,341,340,879 micro-USD). Every other
// valid graph has no canonical result yet, so saves are stored as `pending` with runError E_UNAVAILABLE and explicit
// runs answer 503 E_UNAVAILABLE. A graph without nodes is invalid (V2, E_NO_ENTRY). The version label says "fixture"
// wherever a result shows. ENG-03 replaces this file with `@systemcraft/engine` in core/compute/engine.ts.

export const FIXTURE_ENGINE_VERSION = '0.0.0-fixture';

export class NoFixtureResult extends Error {
  override readonly name = 'NoFixtureResult';
  constructor() {
    super(
      'The calculation engine (module 03) is not built yet: only the I1 sample has a canonical result',
    );
  }
}

/** What the input hash covers: layout, groups, the document ID and its name are UI metadata (CONTRACTS §3.1). */
function semanticOf(doc: ArchitectureDoc): object {
  return {
    nodes: doc.nodes,
    edges: doc.edges,
    workload: doc.workload,
    constraints: doc.constraints,
    settings: doc.settings,
  };
}

const I1_SEMANTIC_JSON = canonicalJson(semanticOf(ArchitectureDoc.parse(i1Doc)));
const I1_RESULT = ValidResult.parse(i1Result);

export function validate(doc: ArchitectureDoc): Issue[] {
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

export function canonicalise(input: EngineInput): { json: string; inputHash: string } {
  const json = canonicalJson({ doc: semanticOf(input.doc), scenario: input.scenario ?? null });
  return { json, inputHash: sha256Hex(json) };
}

/** The I1 fixture result, re-pinned to this input's hash and the loaded bundle versions; throws for anything else. */
export function evaluate(input: EngineInput, bundles: Bundles): EngineResult {
  const issues = validate(input.doc);
  if (issues.length > 0) {
    return { valid: false, issues };
  }
  if (input.scenario !== undefined || canonicalJson(semanticOf(input.doc)) !== I1_SEMANTIC_JSON) {
    throw new NoFixtureResult();
  }
  const { inputHash } = canonicalise(input);
  const repinned = {
    ...I1_RESULT,
    inputHash,
    versions: {
      engine: FIXTURE_ENGINE_VERSION,
      catalog: bundles.catalog.version,
      pricingSnapshot: bundles.pricing.snapshotId,
      assumptions: bundles.assumptions.version,
    },
  };
  // The result hash covers everything but itself (canonical JSON drops undefined members).
  const resultHash = sha256Hex(canonicalJson({ ...repinned, resultHash: undefined }));
  return ValidResult.parse({ ...repinned, resultHash });
}

export function explain(result: ValidResult, pointer: string) {
  const derivation = result.derivations[pointer];
  if (derivation === undefined) {
    throw new Error(`No derivation for ${pointer}`);
  }
  return derivation;
}
