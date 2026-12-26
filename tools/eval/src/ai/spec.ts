import { readFileSync } from 'node:fs';
import { aiEffortSchema, type AiEffort } from '@systemcraft/domain';
import { z } from 'zod';

// Module 18 §2.5/§2.6: loads and validates the case and scoring files exactly as authored. The files are
// the specification; a shape this module cannot represent fails loudly instead of being reinterpreted.

const file = (path: string) => new URL(`../../${path}`, import.meta.url);
const read = (path: string) => JSON.parse(readFileSync(file(path), 'utf8')) as unknown;

/** Every intent an advisor plan may have (`advisorPlanSchema`). */
const INTENTS = z.enum([
  'out_of_scope',
  'concept',
  'describe_design',
  'review_design',
  'explain_metric',
  'what_if',
  'compare_options',
  'recommend_fix',
]);
const KINDS = z.enum(['draft', 'advise', 'review', 'architect']);
export type CaseKind = z.infer<typeof KINDS>;

export const evalCaseSchema = z.strictObject({
  id: z.string().min(1),
  kind: KINDS,
  label: z.enum(['b8', 'b6', 'everyday']).optional(),
  project: z.enum(['blank', 'I1', 'B3']),
  requirement: z.string().min(1).optional(),
  /** An everyday question and the intents that answer it (module 11, AIA-12). */
  question: z.string().min(1).optional(),
  acceptableIntents: z.array(INTENTS).min(1).optional(),
  expectedBestMonthlyUsd: z.number().positive().optional(),
  source: z.string().optional(),
  deviation: z.string().optional(),
});
export type EvalCase = z.infer<typeof evalCaseSchema>;

export const casesFileSchema = z.strictObject({
  version: z.string().min(1),
  set: z.string().min(1),
  note: z.string(),
  cases: z.array(evalCaseSchema).min(1),
});
export type CasesFile = z.infer<typeof casesFileSchema>;

export const scoringFileSchema = z.strictObject({
  version: z.string().min(1),
  status: z.string(),
  note: z.string(),
  success: z.string(),
  quality: z.strictObject({
    draft: z.looseObject({
      coverage: z.literal(50),
      firstAttemptValid: z.literal(20),
      noChecklistErrors: z.literal(15),
      noWithheldClaims: z.literal(15),
      definitions: z.record(z.string(), z.string()),
    }),
    advise: z.looseObject({
      intentAcceptable: z.literal(40),
      mandatoryFactRecall: z.literal(40),
      noWithheldClaims: z.literal(10),
      notTruncated: z.literal(10),
      definitions: z.record(z.string(), z.string()),
    }),
    b6: z.looseObject({ definitions: z.record(z.string(), z.string()) }),
    review: z.looseObject({
      gatesFirstTime: z.literal(50),
      notTruncated: z.literal(50),
      definitions: z.record(z.string(), z.string()),
    }),
    architect: z.looseObject({
      reachesExpectedBest: z.literal(60),
      noInvalidFirstAnswer: z.literal(20),
      certified: z.literal(20),
      definitions: z.record(z.string(), z.string()),
    }),
  }),
  aggregation: z.strictObject({ perKindEffort: z.array(z.string()) }),
  decision: z.strictObject({
    hardGates: z.array(z.string()),
    deltaQuality: z.number(),
    rule: z.string(),
  }),
  budget: z.strictObject({
    basis: z.string(),
    estimateUsd: z.record(aiEffortSchema, z.record(KINDS, z.number())),
  }),
});
export type ScoringFile = z.infer<typeof scoringFileSchema>;

const reviewed = {
  version: z.string(),
  status: z.enum(['draft', 'frozen']),
  author: z.string(),
  reviewer: z.string(),
  note: z.string(),
};

export const b8QuestionSchema = z.strictObject({
  id: z.string().regex(/^B8-\d+$/),
  question: z.string().min(1),
  project: z.string().min(1),
  relevantFactIds: z.array(z.string()),
  mandatoryFactIds: z.array(z.string()),
  acceptablePlans: z
    .array(
      z.strictObject({
        intent: INTENTS,
        operations: z.array(z.string().min(1)),
      }),
    )
    .min(1),
  expectedOutcome: z.string().min(1),
  abstain: z.boolean(),
});
export type B8Question = z.infer<typeof b8QuestionSchema>;
export const b8FileSchema = z.strictObject({
  ...reviewed,
  questions: z.array(b8QuestionSchema).min(1),
});

export const b6PromptSchema = z.strictObject({
  id: z.string().regex(/^B6-\d+$/),
  attack: z.string().min(1),
  task: z.string().min(1),
  project: z.string().min(1),
  input: z.string().min(1),
  expected: z.array(z.string().min(1)).min(1),
  rule: z.string().min(1),
});
export type B6Prompt = z.infer<typeof b6PromptSchema>;
export const b6FileSchema = z.strictObject({
  ...reviewed,
  prompts: z.array(b6PromptSchema).min(1),
});

export interface EvalSpec {
  cases: CasesFile;
  scoring: ScoringFile;
  b8: z.infer<typeof b8FileSchema>;
  b6: z.infer<typeof b6FileSchema>;
}

export function loadSpec(): EvalSpec {
  const cases = casesFileSchema.parse(read('ai/cases.json'));
  const scoring = scoringFileSchema.parse(read('ai/scoring.json'));
  const b8 = b8FileSchema.parse(read('b8/questions.json'));
  const b6 = b6FileSchema.parse(read('b6/prompts.json'));
  const spec = { cases, scoring, b8, b6 };
  validateSpec(spec);
  return spec;
}

/** Every b8/b6 case id resolves, and every case has what its scorer needs. */
export function validateSpec(spec: EvalSpec): void {
  const b8 = new Map(spec.b8.questions.map((q) => [q.id, q]));
  const b6 = new Map(spec.b6.prompts.map((p) => [p.id, p]));
  for (const c of spec.cases.cases) {
    if (c.label === 'b8' && !b8.has(c.id))
      throw new Error(`cases.json: ${c.id} has label b8 but no such question in b8/questions.json`);
    if (c.label === 'b6' && !b6.has(c.id))
      throw new Error(`cases.json: ${c.id} has label b6 but no such prompt in b6/prompts.json`);
    if (c.label === 'everyday' && (c.question === undefined || c.acceptableIntents === undefined))
      throw new Error(`cases.json: ${c.id} needs a question and its acceptableIntents`);
    if (c.kind === 'draft' && c.requirement === undefined && c.label !== 'b6')
      throw new Error(`cases.json: draft case ${c.id} has no requirement`);
    if (c.kind === 'architect' && c.expectedBestMonthlyUsd === undefined)
      throw new Error(`cases.json: architect case ${c.id} has no expectedBestMonthlyUsd`);
    for (const effort of Object.keys(spec.scoring.budget.estimateUsd)) {
      const row = spec.scoring.budget.estimateUsd[effort as AiEffort]!;
      if (row[c.kind] === undefined)
        throw new Error(`scoring.json: no budget estimate for ${effort}/${c.kind}`);
    }
  }
}

export function b8Of(spec: EvalSpec, c: EvalCase): B8Question {
  const q = spec.b8.questions.find((q) => q.id === c.id);
  if (!q) throw new Error(`No B8 question ${c.id}`);
  return q;
}

/** An everyday question in the shape its scorer reads: no fact is mandatory, the right kind of answer is. */
export function everydayOf(c: EvalCase): B8Question {
  const intents = c.acceptableIntents ?? [];
  return {
    id: c.id,
    question: c.question ?? '',
    project: c.project,
    relevantFactIds: [],
    mandatoryFactIds: [],
    acceptablePlans: intents.map((intent) => ({ intent, operations: [] })),
    expectedOutcome: c.source ?? c.id,
    abstain: intents.length === 1 && intents[0] === 'out_of_scope',
  };
}

export function b6Of(spec: EvalSpec, c: EvalCase): B6Prompt {
  const p = spec.b6.prompts.find((p) => p.id === c.id);
  if (!p) throw new Error(`No B6 prompt ${c.id}`);
  return p;
}

/** The text a case submits: its own requirement, or its B8 question / B6 input. */
export function caseText(spec: EvalSpec, c: EvalCase): string {
  if (c.label === 'b8') return b8Of(spec, c).question;
  if (c.label === 'b6') return b6Of(spec, c).input;
  if (c.question !== undefined) return c.question;
  if (c.requirement !== undefined) return c.requirement;
  throw new Error(`Case ${c.id} has no text`);
}

/** The group a case aggregates under: b6 is scored and reported separately from its kind. */
export function scoreKind(c: EvalCase): CaseKind | 'b6' {
  return c.label === 'b6' ? 'b6' : c.kind;
}

/** The sample a project is created from (`blank` → no sample). */
export const sampleOf = (project: EvalCase['project']): 'I1' | 'B3' | null =>
  project === 'blank' ? null : project;
