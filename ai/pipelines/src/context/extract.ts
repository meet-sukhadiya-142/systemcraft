import { type Capability, domainIdSchema, STATED_INPUTS } from '@systemcraft/domain';
import { otherFields, parseQuantities } from '@systemcraft/quality';

/**
 * What the `extract` prompt sees, and nothing else (§2.4): the requirement, its quantities by input ID, the
 * capability vocabulary and the domains. `text` has passed `requirementTextSchema` (NFC, at most 2,000 code points).
 */
export const extractData = (
  text: string,
  capabilities: readonly Pick<Capability, 'id' | 'description'>[],
) => ({
  requirement: text,
  quantities: parseQuantities(text).map((quantity) => {
    const { inputId, span, candidateFields, percentile } = quantity;
    const known = (fields: readonly string[]) => STATED_INPUTS.filter((n) => fields.includes(n));
    return {
      id: inputId,
      words: text.slice(...span),
      // Only inputs the answer may name, what the words suggest first; a percentile target is code's question.
      fields:
        percentile === undefined
          ? [...known(candidateFields), ...known(otherFields(quantity))]
          : [],
    };
  }),
  capabilities: capabilities.map(({ id, description }) => ({ id, description })),
  domains: domainIdSchema.options,
});
