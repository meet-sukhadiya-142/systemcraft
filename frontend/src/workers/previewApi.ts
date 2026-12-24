import {
  type ArchitectureDoc,
  type Bundles,
  type ComputedFinding,
  type ConfirmedRequirement,
  type CoverageReport,
  type Derivation,
  type EngineInput,
  type EngineResult,
  type KnowledgeSubset,
  type PreviewBundle,
  previewBundleSchema,
  type TraitId,
  type ValidResult,
} from '@systemcraft/domain';
import { canonicalise, evaluate, explain, inputHashOf, VERSION } from '@systemcraft/engine';
import { policyFor } from '@systemcraft/knowledge';
import { checklist, coverage } from '@systemcraft/quality';

// CONTRACTS §7 preview worker API (RES-01). It holds no Comlink or DOM code, so tests drive it in-process;
// engine.worker.ts exposes the same object from the Web Worker.

/** The confirmed requirement revision being edited; never part of the engine hash. */
export type PreviewPolicy = { requirement: ConfirmedRequirement | null; traits: TraitId[] };

export interface PolicyCheck {
  findings: ComputedFinding[];
  coverage: CoverageReport | null;
}

/** G4 coverage and G5 findings for one valid result. */
export type PolicyChecker = (args: {
  result: ValidResult;
  doc: ArchitectureDoc;
  policy: PreviewPolicy;
  knowledge: KnowledgeSubset;
  bundles: Bundles;
}) => PolicyCheck;

/** Nothing checked: no findings, coverage not assessed. */
export const NO_POLICY_CHECKS: PolicyChecker = () => ({ findings: [], coverage: null });

/**
 * Module 10's checks, exactly as the server runs them (KNW-09): G5 reads the confirmed requirement's traits only,
 * G4 reads the requirement being edited. COST-04 and COST-06 need counterfactual engine runs, which only the server
 * makes after a save, so they appear in stored findings and never in the preview.
 */
export const knowledgeChecks: PolicyChecker = ({ result, doc, policy, knowledge, bundles }) => {
  const { requirement } = policy;
  const confirmed = policyFor(requirement?.confirmed ? requirement : null, [], knowledge);
  return {
    findings: checklist(doc, result, confirmed, knowledge, bundles),
    coverage: requirement
      ? coverage(
          requirement.spec,
          doc,
          result,
          knowledge,
          policyFor(requirement, [], knowledge),
          bundles,
        )
      : null,
  };
};

export interface EvaluateReply extends PolicyCheck {
  seq: number;
  inputHash: string;
  result: EngineResult;
  durationMs: number;
}

export interface SurgeReply {
  seq: number;
  results: { multiplier: number; inputHash: string; result: EngineResult }[];
}

export interface PreviewWorkerApi {
  init(bundle: PreviewBundle): Promise<{ engineVersion: string; digests: Record<string, string> }>;
  setPolicy(policy: PreviewPolicy): Promise<{ policyRev: number }>;
  evaluate(req: { seq: number; input: EngineInput }): Promise<EvaluateReply>;
  recheckPolicy(req: {
    seq: number;
    result: ValidResult;
    doc: ArchitectureDoc;
  }): Promise<PolicyCheck & { seq: number }>;
  surgePreview(req: {
    seq: number;
    input: EngineInput;
    multipliers: number[];
    mode: 'sustained' | 'burst';
  }): Promise<SurgeReply>;
  explain(req: { result: ValidResult; pointer: string }): Promise<Derivation | null>;
}

export interface PreviewApiOptions {
  policy?: PolicyChecker;
  /** The engine's `evaluate`; tests wrap it to count runs. */
  engine?: (input: EngineInput, bundles: Bundles) => EngineResult;
  now?: () => number;
}

/** The digests `init` reports, named like the `/api/meta` digests they are compared with. */
export function bundleDigests(bundle: PreviewBundle): Record<string, string> {
  const { catalog, pricing, assumptions } = bundle.bundles;
  return {
    catalog: catalog.digest,
    pricingSnapshot: pricing.digest,
    assumptions: assumptions.digest,
    knowledge: bundle.knowledge.digest,
  };
}

/** The input at one multiplier; a what-if carries the surge nested, and only above 1× (CONTRACTS §5.6). */
function withSurge(
  input: EngineInput,
  multiplier: number,
  mode: 'sustained' | 'burst',
): EngineInput {
  const surge = { kind: 'surge', multiplier, mode } as const;
  if (input.scenario?.kind === 'whatif') {
    const whatif = { kind: 'whatif', patch: input.scenario.patch } as const;
    return { doc: input.doc, scenario: multiplier > 1 ? { ...whatif, surge } : whatif };
  }
  return { doc: input.doc, scenario: surge };
}

export function createPreviewApi(options: PreviewApiOptions = {}): PreviewWorkerApi {
  const checkPolicy = options.policy ?? knowledgeChecks;
  const run = options.engine ?? evaluate;
  const now = options.now ?? (() => performance.now());
  let bundles: Bundles | null = null;
  let knowledge: KnowledgeSubset | null = null;
  let policy: PreviewPolicy = { requirement: null, traits: [] };
  let policyRev = 0;
  // The last evaluation, so an input with the same hash (a label edit, an undo) never re-runs the engine.
  let last: { inputHash: string; result: EngineResult; durationMs: number } | null = null;

  const loaded = (): Bundles => {
    if (!bundles) throw new Error('The preview worker has no bundle yet: call init() first');
    return bundles;
  };
  const hashOf = (input: EngineInput, b: Bundles): string => {
    try {
      return inputHashOf(canonicalise(input.doc, input.scenario, b), b);
    } catch {
      // A malformed document has no canonical form; the engine reports why.
      return '';
    }
  };
  const check = (result: ValidResult, doc: ArchitectureDoc): PolicyCheck =>
    bundles && knowledge
      ? checkPolicy({ result, doc, policy, knowledge, bundles })
      : { findings: [], coverage: null };
  const checksFor = (result: EngineResult, doc: ArchitectureDoc): PolicyCheck =>
    result.valid ? check(result, doc) : { findings: [], coverage: null };

  return {
    async init(bundle) {
      const parsed = previewBundleSchema.safeParse(bundle);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new Error(
          `The preview bundle does not match its contract (CONTRACTS §7)${issue ? `: ${issue.path.join('/')} ${issue.message}` : ''}`,
        );
      }
      bundles = parsed.data.bundles;
      knowledge = parsed.data.knowledge;
      last = null;
      return { engineVersion: VERSION, digests: bundleDigests(parsed.data) };
    },

    async setPolicy(next) {
      policy = next;
      policyRev += 1;
      return { policyRev };
    },

    async evaluate({ seq, input }) {
      const b = loaded();
      const inputHash = hashOf(input, b);
      if (inputHash && last?.inputHash === inputHash) {
        return {
          seq,
          inputHash,
          result: last.result,
          ...checksFor(last.result, input.doc),
          durationMs: last.durationMs,
        };
      }
      const started = now();
      const result = run(input, b);
      const durationMs = now() - started;
      last = inputHash ? { inputHash, result, durationMs } : null;
      return { seq, inputHash, result, ...checksFor(result, input.doc), durationMs };
    },

    async recheckPolicy({ seq, result, doc }) {
      return { seq, ...check(result, doc) };
    },

    async surgePreview({ seq, input, multipliers, mode }) {
      const b = loaded();
      return {
        seq,
        results: multipliers.map((multiplier) => {
          const scaled = withSurge(input, multiplier, mode);
          const result = run(scaled, b);
          return { multiplier, inputHash: hashOf(scaled, b), result };
        }),
      };
    },

    async explain({ result, pointer }) {
      return explain(result, pointer) ?? null;
    },
  };
}
