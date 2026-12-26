import { z } from 'zod';
import { idSchema } from '../ids.js';
import { regimeSchema } from './engine.js';
import { variantIdSchema } from './graph.js';
import { claimSetSchema } from './llm.js';

// CONTRACTS §3.7 [GD]: issued claims, fact bindings and the grounding gate (G6–G8). Built by modules 11 and 13; a
// model is shown claim IDs and subjects, never the values behind them.

const id = z.string().min(1).max(100);
const runPointer = z.strictObject({ runId: idSchema('run'), pointer: z.string() });

/** Exactly one operand form: a value of one run, or a stored comparison delta with both runs. */
export const claimOperandSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('run'), ...runPointer.shape }),
  z.strictObject({
    kind: z.literal('delta'),
    scenarioSetId: idSchema('scn'),
    deltaId: id,
    from: runPointer,
    to: runPointer,
  }),
]);
export type ClaimOperand = z.infer<typeof claimOperandSchema>;

export const issuedClaimSchema = z
  .strictObject({
    claimId: id,
    subject: z.string(),
    metric: z.string(),
    optionId: id.optional(),
    regime: regimeSchema.optional(),
    unit: z.string(),
    comparator: z.enum(['higher', 'lower', 'equal', 'meets', 'violates']).optional(),
    operand: claimOperandSchema,
    formula: z.string().optional(),
  })
  .meta({ id: 'IssuedClaim' });
export type IssuedClaim = z.infer<typeof issuedClaimSchema>;

/** What `advisor_plan` receives: no values. */
export const claimCatalogEntrySchema = z
  .strictObject({
    claimId: id,
    subject: z.string(),
    metric: z.string(),
    regime: regimeSchema.optional(),
  })
  .meta({ id: 'ClaimCatalogEntry' });
export type ClaimCatalogEntry = z.infer<typeof claimCatalogEntrySchema>;

export const factBindingSchema = z
  .strictObject({
    factId: id,
    /** Null applies to the whole question (notes). */
    optionId: id.nullable(),
    dimension: z.string(),
    variants: z.union([z.literal('all'), z.tuple([variantIdSchema], variantIdSchema)]),
    conditions: z.array(z.string()),
  })
  .meta({ id: 'FactBinding' });
export type FactBinding = z.infer<typeof factBindingSchema>;

export const groundingContextSchema = z
  .strictObject({
    issuedClaims: z.array(issuedClaimSchema),
    bindings: z.array(factBindingSchema),
    requiredDimensions: z.array(z.strictObject({ optionId: id, dimension: z.string() })),
    allowList: z.array(z.string()),
  })
  .meta({ id: 'GroundingContext' });
export type GroundingContext = z.infer<typeof groundingContextSchema>;

export const groundingReportSchema = z
  .strictObject({
    accepted: claimSetSchema,
    withheld: z.array(z.strictObject({ path: z.string(), code: z.string() })),
    g8: z.array(z.strictObject({ optionId: id, pro: z.boolean(), con: z.boolean() })),
    status: z.enum(['pass', 'repairable', 'degraded']),
  })
  .meta({ id: 'GroundingReport' });
export type GroundingReport = z.infer<typeof groundingReportSchema>;
