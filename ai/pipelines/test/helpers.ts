import { readFileSync } from 'node:fs';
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
} from '@systemcraft/domain';
import { evaluate, validate } from '@systemcraft/engine';
import { loadDefaultKnowledge, retrieve } from '@systemcraft/knowledge';
import { sizeAll } from '@systemcraft/optimizer';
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
export const prompts = loadPrompts(new URL('../prompts', import.meta.url).pathname);

export const noPolicy: PolicyContext = {
  requirementRev: null,
  source: 'none',
  capabilities: [],
  traits: [],
  rules: [],
  locks: [],
  knowledgeDigest: knowledge.digest,
};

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
