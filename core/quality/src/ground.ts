import type { ClaimSet, GroundingContext, GroundingReport } from '@systemcraft/domain';
import { proseProblem } from './g6/prose.js';
import { boundTo, contradictsDelta } from './g7/evidence.js';

/**
 * G6 and G7 over one claim set (A§2.6): what survives is safe to render, everything else is withheld with a code and
 * never re-sourced. `repairable` means some of it was withheld; `degraded` means nothing valid is left. The
 * caller repairs while its allowance lasts, then shows what was accepted with the count. `g8` reports which side of the
 * trade-off each option has evidence for; module 13 owns what follows from it.
 */
export function ground(claims: ClaimSet, ctx: GroundingContext): GroundingReport {
  const withheld: GroundingReport['withheld'] = [];
  const keep = <T>(items: readonly T[], list: string, problem: (item: T) => string | null): T[] =>
    items.filter((item, index) => {
      const code = problem(item);
      if (code !== null) withheld.push({ path: `/${list}/${index}`, code });
      return code === null;
    });

  const issued = new Set(ctx.issuedClaims.map((c) => c.claimId));
  const claimIds = keep([...new Set(claims.claimIds)], 'claimIds', (id) =>
    issued.has(id) ? null : 'unissued_claim',
  );
  const prosCons = keep(claims.prosCons, 'prosCons', (item) => {
    if (contradictsDelta(item, ctx.issuedClaims)) return 'reversed_direction';
    return (
      proseProblem(item.text, ctx.allowList) ??
      (item.factIds.every((id) => boundTo(id, ctx.bindings, item)) ? null : 'unbound_fact')
    );
  });
  const notes = keep(
    claims.notes,
    'notes',
    ({ text, factIds }) =>
      proseProblem(text, ctx.allowList) ??
      (factIds.every((id) => boundTo(id, ctx.bindings, null)) ? null : 'unbound_fact'),
  );

  const options = [...new Set(ctx.requiredDimensions.map((r) => r.optionId))];
  const has = (optionId: string, polarity: 'pro' | 'con') =>
    prosCons.some((p) => p.optionId === optionId && p.polarity === polarity);
  const accepted = claimIds.length + prosCons.length + notes.length;
  return {
    accepted: { claimIds, prosCons, notes },
    withheld,
    g8: options.map((optionId) => ({
      optionId,
      pro: has(optionId, 'pro'),
      con: has(optionId, 'con'),
    })),
    status: accepted === 0 ? 'degraded' : withheld.length > 0 ? 'repairable' : 'pass',
  };
}
