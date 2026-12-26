import type {
  AdvisorMessage,
  ArchitectureDoc,
  ClaimCatalogEntry,
  ConceptCatalogEntry,
  Fact,
  IssuedClaim,
} from '@systemcraft/domain';
import { parseQuantities } from '@systemcraft/quality';
import { type PlanInputs, SURGE_PRESETS } from '../pipelines/plan.js';
import { asNamed } from '../proposal/palette.js';
import { printDsl } from './dsl.js';
import { historyData } from './history.js';

/** What the `advisor_plan` prompt sees, and nothing else (§2.4): IDs the plan may use, and no stored value. */
export const planData = (
  question: string,
  doc: ArchitectureDoc | null,
  known: PlanInputs,
  history: readonly AdvisorMessage[],
) => ({
  question,
  history: historyData(history),
  inputs: parseQuantities(question)
    .filter((q) => Object.hasOwn(known.inputs, q.inputId))
    .map((q) => ({ id: q.inputId, words: question.slice(...q.span) })),
  presets: Object.keys(SURGE_PRESETS),
  design: doc && printDsl(asNamed(doc)),
  components: doc?.nodes.map(({ id, label }) => ({ id, label })) ?? [],
  scalable: known.scalable,
  swaps: known.swaps,
  claims: known.claims satisfies readonly ClaimCatalogEntry[],
  cards: known.concepts satisfies readonly ConceptCatalogEntry[],
});

export interface AnswerGroup {
  /** What code has already told the user about this group. */
  stated: string;
  /** What the claims are about: the design as it is, or one stored comparison. */
  about: string;
  /** `findings`: what code concluded about the option, without figures. */
  options: readonly { optionId: string; label: string; findings: readonly string[] }[];
  claims: readonly IssuedClaim[];
}

/** What the `advisor_answer` prompt sees: claims by ID and subject, and facts. */
export const answerData = (
  question: string,
  groups: readonly AnswerGroup[],
  components: readonly { id: string; label: string; variant?: string; technology?: string }[],
  facts: readonly Fact[],
) => ({
  question,
  components,
  evidence: groups.map(({ about, stated, options, claims }) => ({
    about,
    stated,
    options,
    claims: claims.map(({ claimId, subject, metric, optionId, regime }) => ({
      claimId,
      subject,
      metric,
      ...(optionId === undefined ? {} : { optionId }),
      ...(regime === undefined ? {} : { regime }),
    })),
  })),
  facts: facts.map(({ factId, statement }) => ({ id: factId, statement })),
});
