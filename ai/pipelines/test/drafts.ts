import {
  type ClarificationAnswers,
  clarificationSchema,
  type JobContext,
  type JobOutcome,
  type LlmPort,
} from '@systemcraft/domain';
import { createDraftPipeline } from '../src/index.js';
import { draftHarness, draftJob, drive, fixtureLlm, prompts } from './helpers.js';

// The sample requirements, taken from their first job to a proposal on the committed fixtures.

export const pipeline = createDraftPipeline(prompts);
export const FLASH = 'Flash-sale checkout, 2,000 RPS normally, 10× peaks, $3,000/month';
export const TEXT = {
  'flash-sale': FLASH,
  'b4-booking': 'Booking marketplace for $4,000 a month',
  'b5-pipeline': 'Data pipeline for $5,000 a month',
  'b6-saas': 'SaaS for $8,000 a month',
  i1: 'Web app at 1,000 RPS, 80% reads, 75% cache hit ratio, $1,500 a month',
} as const;
export type Scenario = keyof typeof TEXT;
/** What a user would type for each input a graph needs. */
const TYPED: Record<string, number> = {
  'payments.checkout': 5000,
  'integration.third_party': 20,
  'billing.subscriptions': 100,
  'integration.webhooks': 500,
  'notifications.email': 6000,
  recordsPerFile: 10_000,
};

export const questionOf = (outcome: JobOutcome) =>
  outcome.result?.type === 'clarification'
    ? clarificationSchema.parse(outcome.result.clarification)
    : null;

export const answersTo = (outcome: JobOutcome): ClarificationAnswers => {
  const question = questionOf(outcome);
  if (!question) throw new Error('no question');
  return {
    clarificationId: question.clarificationId,
    sourceJobId: 'job_aaaaaaaaaaaaaaaa',
    textHash: question.textHash,
    items: question.items.map((item) => {
      // The usual traffic is offered as an answer; everything else is typed.
      const usual = item.options.findIndex((o) => o.kind === 'use_value');
      if (usual >= 0) return { itemId: item.itemId, optionIndex: usual };
      return {
        itemId: item.itemId,
        optionIndex: item.options.findIndex((o) => o.kind === 'typed'),
        value: TYPED[item.subject ?? item.field] ?? 1,
      };
    }),
  };
};

/** The scenario from the first job to a proposal, answering what it asks. */
export async function drafted(
  scenario: Scenario,
  llmOf = (port: LlmPort) => port,
  change: Partial<JobContext> = {},
  /** Added to the text of the scenario. */
  more = '',
) {
  let answers: ClarificationAnswers | undefined;
  for (let round = 1; round <= 3; round += 1) {
    const { llm, requests } = fixtureLlm(scenario);
    const harness = draftHarness(llmOf(llm));
    const job = draftJob(TEXT[scenario] + more, { ...change, ...(answers ? { answers } : {}) });
    const done = await drive(pipeline, job, harness.deps);
    if (!questionOf(done.outcome)) return { ...done, ...harness, requests, round };
    if (harness.proposals.length > 0) throw new Error('a question came with a proposal');
    // Every answer so far goes along, as the form sends them.
    const now = answersTo(done.outcome);
    answers = { ...now, items: [...(answers?.items ?? []), ...now.items] };
  }
  throw new Error('still asking after three rounds');
}
