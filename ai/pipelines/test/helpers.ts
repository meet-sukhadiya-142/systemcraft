import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defaultRawBundles, loadBundles } from '@systemcraft/catalog';
import {
  architectureDocSchema,
  type ArchitectureDoc,
  type Bundles,
  type LlmCallRequest,
  llmFixtureSchema,
  type ClarificationAnswers,
  type DecisionReport,
  decisionReportSchema,
  type JobContext,
  type Knowledge,
  type LlmPort,
  type Pipeline,
  type PipelineDeps,
  type PipelineEvent,
  type PolicyContext,
  type ProposalRecord,
  type BasisRequest,
  type EngineInput,
  type EnumerateControl,
  type SearchResult,
  type SearchScope,
  hashCanonical,
  type OptionInput,
  type ScenarioComputation,
  type ScenarioRequest,
  type ScenarioSet,
  scenarioSetSchema,
  type StoredRun,
  type ValidResult,
} from '@systemcraft/domain';
import { evaluate, validate } from '@systemcraft/engine';
import { loadDefaultKnowledge, retrieve } from '@systemcraft/knowledge';
import {
  applyMove,
  cheapestWithoutBudget,
  declareSpace,
  enumerate,
  inputAt,
  sizeAll,
} from '@systemcraft/optimizer';
import { compare, createBasis, scaling, surge, swap } from '@systemcraft/scenarios';
import { loadPrompts } from '../src/prompts.js';

const loaded = loadBundles(defaultRawBundles());
if (!loaded.ok) throw new Error('bundles failed to load');
export const bundles: Bundles = loaded.bundles;

const domain = new URL('../../../core/domain/fixtures/api/', import.meta.url);
export const apiFixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(name, domain), 'utf8'));

export const SYSTEMS = ['i1', 'b3', 'b4', 'b5', 'b6'] as const;
export type SystemId = (typeof SYSTEMS)[number];
export const seed = (id: SystemId): ArchitectureDoc =>
  architectureDocSchema.parse(apiFixture(`architecture-doc.${id}.json`));

const fixtures = new URL('../../fixtures/', import.meta.url);

/** An `LlmPort` that answers with a scenario's committed fixtures in order, and keeps every request. */
export function fixtureLlm(scenario: string) {
  const requests: LlmCallRequest<unknown>[] = [];
  const count = new Map<string, number>();
  const llm: LlmPort = {
    async call(request) {
      requests.push(request);
      const attempt = (count.get(request.task) ?? 0) + 1;
      count.set(request.task, attempt);
      const { status, response, usage } = llmFixtureSchema.parse(
        JSON.parse(
          readFileSync(new URL(`${request.task}/${scenario}/${attempt}.json`, fixtures), 'utf8'),
        ),
      );
      const meta = { origin: 'fixture', cached: false, attempt, costMicroUsd: 0 } as const;
      const used = usage && { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens };
      if (status === 'invalid') request.schema.safeParse(response);
      if (status !== 'ok') return { ...meta, usage: used, status, code: `E_TEST_${status}` };
      const parsed = request.schema.safeParse(response);
      return parsed.success
        ? { ...meta, usage: used, status: 'ok', value: parsed.data }
        : { ...meta, usage: used, status: 'invalid', code: 'E_TEST_invalid' };
    },
  };
  return { llm, requests };
}

const loadedKnowledge = loadDefaultKnowledge();
if (!loadedKnowledge.ok) throw new Error('knowledge failed to load');
export const knowledge: Knowledge = loadedKnowledge.knowledge;
export const prompts = loadPrompts(fileURLToPath(new URL('../prompts', import.meta.url)));

export const noPolicy: PolicyContext = {
  requirementRev: null,
  source: 'none',
  capabilities: [],
  traits: [],
  rules: [],
  locks: [],
  knowledgeDigest: knowledge.digest,
};

/** The scenario service over the pure scenario functions: every option's run is stored under its own ID. */
export function scenarioHarness(doc: ArchitectureDoc) {
  const runs = new Map<string, StoredRun>();
  const sets: ScenarioSet[] = [];
  const requests: ScenarioRequest[] = [];
  const id = (prefix: string, n: number) =>
    `${prefix}_${n
      .toString(26)
      .padStart(16, '0')
      .replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 26)))}`;
  const store = (input: EngineInput, result: ValidResult): string => {
    const known = [...runs.values()].find((r) => r.result.inputHash === result.inputHash);
    if (known) return known.runId;
    const runId = id('run', runs.size + 1);
    runs.set(runId, { runId, input, result, durationMs: 1 });
    return runId;
  };
  const basisOf = (basis: BasisRequest) =>
    createBasis(
      {
        versionId: basis.versionId,
        docHash: hashCanonical(doc),
        requirementRev: null,
        doc,
        surge: basis.surge
          ? { kind: 'surge', ...basis.surge }
          : { kind: 'surge', multiplier: 1, mode: 'sustained' },
        knowledgeVersion: 'test',
      },
      bundles,
    );
  const compute = (request: ScenarioRequest): ScenarioComputation => {
    switch (request.kind) {
      case 'surge':
        return surge(basisOf(request.basis), { kind: 'surge', ...request.spec }, bundles, noPolicy);
      case 'scaling':
        return scaling(basisOf(request.basis), request.nodeId, bundles, noPolicy)!;
      case 'swap':
        return swap(basisOf(request.basis), request.target, bundles, noPolicy);
      case 'compare': {
        const basis = basisOf(request.target);
        const options = request.options.map((ref, i): OptionInput => {
          if (ref.kind !== 'scenario_option') throw new Error('not used');
          const from = sets.find((s) => s.scenarioSetId === ref.scenarioSetId)!;
          const option = from.options.find((o) => o.optionId === ref.optionId)!;
          return {
            optionKey: 'ABCD'.charAt(i),
            kind: option.kind,
            label: option.label,
            ref,
            versionId: basis.versionId,
            patch: option.patch,
            doc: runs.get(option.runId!)!.input.doc,
          };
        });
        return compare(basis, options, bundles, noPolicy);
      }
    }
  };
  const run = async (request: ScenarioRequest): Promise<ScenarioSet> => {
    requests.push(request);
    const computed = compute(request);
    const runOf = new Map(
      computed.options.flatMap((o) =>
        o.input && o.result?.valid ? [[o.optionKey, store(o.input, o.result)] as const] : [],
      ),
    );
    const basis = basisOf(request.kind === 'compare' ? request.target : request.basis);
    const set = scenarioSetSchema.parse({
      scenarioSetId: id('scn', sets.length + 1),
      projectId: 'prj_aaaaaaaaaaaaaaaa',
      versionId: basis.versionId,
      basis,
      kind: computed.kind,
      spec:
        request.kind === 'surge'
          ? { kind: 'surge', ...request.spec }
          : request.kind === 'scaling'
            ? { kind: 'scaling', nodeId: request.nodeId }
            : request.kind === 'swap'
              ? { kind: 'swap', ...request.target }
              : { optionRefs: request.options },
      options: computed.options.map((o) => {
        const result = o.result?.valid ? o.result : null;
        return {
          optionId: o.optionKey,
          kind: o.kind,
          label: o.label,
          patch: o.patch,
          runId: runOf.get(o.optionKey) ?? null,
          inputHash: o.inputHash,
          resultHash: result?.resultHash ?? null,
          verdict: result?.verdict.overall ?? null,
          totalMicroUsd: result?.cost.status === 'AVAILABLE' ? result.cost.totalMicroUsd : null,
          systemMaxRps: result?.ceilings.systemMaxRps ?? null,
          e2eMs: result?.regimes.baseline.latency.e2eMs ?? null,
          ...(o.blocked ? { blocked: o.blocked } : {}),
          ...(o.sizing ? { sizing: o.sizing } : {}),
          notes: o.notes,
        };
      }),
      comparison: {
        ...computed.comparison,
        deltas: computed.comparison.deltas.map(({ operands, ...delta }) => ({
          ...delta,
          operands: operands.map((o) => ({ runId: runOf.get(o.optionKey), pointer: o.pointer })),
        })),
      },
      ...(computed.surge ? { surge: computed.surge } : {}),
      createdAt: '2026-12-25T00:00:00.000Z',
    });
    sets.push(set);
    return set;
  };
  return { run, runs, sets, requests, store };
}

/** The draft's ports over the real engine, sizer and knowledge, with an in-memory store. */
export function draftHarness(llm: LlmPort) {
  const proposals: ProposalRecord[] = [];
  const reports: DecisionReport[] = [];
  const unused = () => Promise.reject(new Error('not used'));
  const throws = () => {
    throw new Error('not used');
  };
  const deps: PipelineDeps = {
    llm,
    engine: {
      validate: async (doc) => validate({ doc }, bundles),
      run: async (input) => {
        const result = evaluate(input, bundles);
        if (!result.valid) return { ok: false, issues: result.issues };
        const runId = 'run_aaaaaaaaaaaaaaaa';
        return { ok: true, run: { runId, inputHash: result.inputHash, resultHash: 'r', result } };
      },
      explain: unused,
      getRun: unused,
    },
    optimizer: {
      sizeAll: async (input, target, policy = noPolicy) => sizeAll(input, target, bundles, policy),
      applyMove: throws,
      declareScope: unused,
      search: throws,
      resumable: unused,
    },
    scenarios: { run: unused, get: unused },
    knowledge: {
      k: knowledge,
      retrieve: (request) => retrieve(request, knowledge),
      conceptCatalog: () => [],
      evaluatePredicate: throws,
    },
    bundles,
    store: {
      saveProposal: async (record) => {
        proposals.push(record);
        return 'prp_aaaaaaaaaaaaaaaa';
      },
      saveReport: async (report) => {
        const reportId = 'rpt_aaaaaaaaaaaaaaaa';
        reports.push(decisionReportSchema.parse({ ...report, reportId }));
        return reportId;
      },
      saveCandidate: unused,
      saveAdvisorMessage: unused,
      saveFindings: unused,
      reviewOf: async () => null,
    },
    span: { start: unused },
    checkpoint: { load: async () => ({}), save: async () => {} },
  };
  return { deps, proposals, reports };
}

export const draftJob = (
  requirement: string,
  change: Partial<JobContext> & { answers?: ClarificationAnswers } = {},
): JobContext => {
  const { answers, ...rest } = change;
  return {
    jobId: 'job_aaaaaaaaaaaaaaaa',
    projectId: 'prj_aaaaaaaaaaaaaaaa',
    workspaceId: 'wsp_aaaaaaaaaaaaaaaa',
    kind: 'draft',
    input: { kind: 'draft', requirement, ...(answers ? { answers } : {}) },
    tags: [],
    baseVersionId: null,
    basis: null,
    requirementRev: null,
    requirement: null,
    policy: noPolicy,
    proposal: null,
    baseline: null,
    destinationHeadVersionId: 'ver_aaaaaaaaaaaaaaaa',
    attempt: 1,
    attemptDeadline: '2099-01-01T00:00:00.000Z',
    jobDeadline: '2099-01-01T00:00:00.000Z',
    remaining: { llmCalls: 3, repairs: 2, searchEvaluations: 0 },
    checkpoint: {},
    config: {},
    signal: { aborted: false, addEventListener: () => {}, removeEventListener: () => {} },
    ...rest,
  };
};

export async function drive(pipeline: Pipeline, job: JobContext, deps: PipelineDeps) {
  const events: PipelineEvent[] = [];
  const run = pipeline(job, deps);
  for (;;) {
    const next = await run.next();
    if (next.done) return { outcome: next.value, events };
    events.push(next.value);
  }
}

/** The certified search behind its port, on the real enumerator: what it proves is what the server's would. */
export function searchHarness(
  deps: PipelineDeps,
  runs: ReturnType<typeof scenarioHarness>,
  doc: ArchitectureDoc,
  policy: PolicyContext = noPolicy,
  options: { stopAfter?: number | undefined; before?: () => Promise<void> } = {},
) {
  let scope: SearchScope | undefined;
  deps.optimizer.applyMove = applyMove;
  deps.optimizer.declareScope = async (baseline, request) =>
    (scope = {
      scopeId: 'scp_aaaaaaaaaaaaaaaa',
      basisId: null,
      baselineRunId: baseline.runId,
      requirementRev: null,
      space: {
        scopeId: 'scp_aaaaaaaaaaaaaaaa',
        ...declareSpace({ doc }, request, bundles, policy),
      },
      spaceDigest: '0'.repeat(64),
      policyDigest: '0'.repeat(64),
      versions: {
        engine: 'e',
        catalog: 'c',
        pricingSnapshot: 'p',
        assumptions: 'a',
        knowledge: 'k',
      },
      createdAt: '2026-12-26T00:00:00.000Z',
      policy,
      proposalId: null,
      buildSha: 'test',
    });
  deps.optimizer.search = (declared) => {
    const finish = async () => {
      await options.before?.();
      const search = enumerate({ doc }, declared.space, bundles, policy);
      let stored = 0;
      let control: EnumerateControl | undefined;
      for (;;) {
        const next = search.next(control);
        if (next.done) {
          const summary = next.value;
          if (summary.status === 'INFEASIBLE') {
            const priced = cheapestWithoutBudget({ doc }, declared.space, bundles, policy);
            if (priced) summary.withoutBudget = priced;
          }
          const position = summary.winner?.position ?? summary.continuation?.incumbent?.position;
          const input = position && inputAt({ doc }, declared.space, position, policy, bundles);
          const best = input && evaluate(input, bundles);
          const runId = input && best?.valid ? runs.store(input, best) : undefined;
          const refs = {
            scopeId: declared.scopeId,
            coverageId: 'cov_aaaaaaaaaaaaaaaa',
            certificateId: 'crt_aaaaaaaaaaaaaaaa',
          };
          const result = (
            summary.status === 'OPTIMAL'
              ? { ...refs, status: 'OPTIMAL', winnerRunId: runId! }
              : summary.status === 'INFEASIBLE'
                ? { ...refs, status: 'INFEASIBLE', limiting: summary.limiting ?? [] }
                : {
                    scopeId: refs.scopeId,
                    coverageId: refs.coverageId,
                    status: 'INCOMPLETE',
                    reason: 'The search was cancelled.',
                    ...(runId ? { bestVerifiedRunId: runId } : {}),
                  }
          ) as SearchResult;
          return { result, summary };
        }
        if (next.value.kind !== 'candidate') stored += 1;
        control = stored === options.stopAfter ? { stop: 'cancelled' } : undefined;
      }
    };
    return { candidates: (async function* () {})(), done: finish() };
  };
  return { scope: () => scope };
}
