import { z } from 'zod';
import { decisionReportSchema, renderedAnswerSchema } from './ai.js';
import { comparisonSchema, scenarioOptionSchema } from './scenarios.js';

/**
 * CONTRACTS §3.7 `DecisionReport` in full: what module 13 writes and its report view reads. The read model in ai.ts
 * keeps the parts every report has, because a report also stores other jobs' text.
 */
export const decisionReportDetailSchema = decisionReportSchema.extend({
  options: z.array(scenarioOptionSchema),
  comparison: comparisonSchema,
  prosCons: z.array(
    z.strictObject({
      optionId: z.string(),
      dimension: z.string(),
      polarity: z.enum(['pro', 'con']),
      rendered: renderedAnswerSchema,
    }),
  ),
  /** What to watch and how to reduce it: the cited "consider" notes, apart from the narrative. */
  risks: z.array(renderedAnswerSchema).optional(),
  /** Applicable dimensions no accepted pro or con covers (G8). */
  missingDimensions: z.array(z.strictObject({ optionId: z.string(), dimension: z.string() })),
});
export type DecisionReportDetail = z.infer<typeof decisionReportDetailSchema>;
