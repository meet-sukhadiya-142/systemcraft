import type { ClaimSet, FactBinding, IssuedClaim } from '@systemcraft/domain';

// G7 (A§2.6, module 11 §2.8): being retrieved is not enough. A fact supports an item only through a binding that code
// made for that option and dimension, and no item may argue against the sign of a stored delta.

/** Notes cite facts bound to the whole question (`optionId: null`); a pro or con cites its own option's. */
export const boundTo = (
  factId: string,
  bindings: readonly FactBinding[],
  place: { optionId: string; dimension: string } | null,
): boolean =>
  bindings.some(
    (b) =>
      b.factId === factId &&
      (place
        ? b.optionId === place.optionId && b.dimension === place.dimension
        : b.optionId === null),
  );

const FALLS =
  /\b(?:cheap(?:er|est)|less expensive|sav(?:e|es|ed|ings?)|fast(?:er|est)|quick(?:er|est)|lower|lowest|less|reduc\w+|decreas\w+|cuts?)\b/i;
const RISES =
  /\b(?:more expensive|slow(?:er|est)|higher|highest|more|increas\w+|rais\w+|rises?|grows?)\b/i;
const SUBJECT: Readonly<Record<string, RegExp>> = {
  monthlyCost: /\b(?:cost|cheap|expensive|sav|price|bill|spend)/i,
  e2eMs: /\b(?:latency|fast|slow|quick|response)/i,
};

/** Whether the text claims a direction that the option's own delta contradicts ("saves" on an increase). */
export function contradictsDelta(
  item: ClaimSet['prosCons'][number],
  claims: readonly IssuedClaim[],
): boolean {
  const falls = FALLS.test(item.text);
  if (falls === RISES.test(item.text)) return false;
  return claims.some(
    (c) =>
      c.operand.kind === 'delta' &&
      c.optionId === item.optionId &&
      SUBJECT[c.metric]?.test(item.text) &&
      c.comparator === (falls ? 'higher' : 'lower'),
  );
}
