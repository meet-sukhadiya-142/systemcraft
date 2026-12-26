import { type Capability, domainIdSchema, STATED_INPUTS } from '@systemcraft/domain';
import { parseQuantities } from '@systemcraft/quality';

/**
 * What the `extract` prompt sees, and nothing else (§2.4): the requirement, its quantities by input ID, the
 * capability vocabulary and the domains. `text` has passed `requirementTextSchema` (NFC, at most 2,000 code points).
 */
export const extractData = (
  text: string,
  capabilities: readonly Pick<Capability, 'id' | 'description'>[],
) => ({
  requirement: text,
  quantities: parseQuantities(text).map(({ inputId, span, candidateFields, percentile }) => ({
    id: inputId,
    words: text.slice(...span),
    // Only inputs the answer may name; a percentile target is code's question to the user.
    fields:
      percentile === undefined
        ? STATED_INPUTS.filter((name) => candidateFields.includes(name))
        : [],
  })),
  capabilities: capabilities.map(({ id, description }) => ({ id, description })),
  domains: domainIdSchema.options,
});
