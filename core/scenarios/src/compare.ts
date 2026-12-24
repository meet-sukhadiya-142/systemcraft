import {
  type ArchitectureDoc,
  type Bundles,
  type ComputedOption,
  isMoveError,
  type OptionInput,
  type OptionPatch,
  type PolicyContext,
  type ScenarioBasis,
  type ScenarioComputation,
} from '@systemcraft/domain';
import { applyMove, applySizing, inputHash } from '@systemcraft/optimizer';
import { compareOptions, deltasBetween } from './comparison.js';
import { evaluateOption, overBudget, validResult } from './option.js';

/** The design a stored option describes: its basis design, then its moves, then its sizes. */
export function patchedDoc(
  doc: ArchitectureDoc,
  patch: OptionPatch | null,
  bundles: Bundles,
): ArchitectureDoc | null {
  let next = doc;
  for (const move of patch?.moves ?? []) {
    const moved = applyMove(next, move);
    if (isMoveError(moved)) return null;
    next = moved;
  }
  return applySizing(next, patch?.sizing ?? [], bundles);
}

/**
 * CONTRACTS §8: chosen designs at one common load (A§9.7). Each takes the target's workload and constraints, with
 * the target surge applied once. A blocked option is listed and never evaluated.
 */
export function compare(
  target: ScenarioBasis,
  inputs: readonly OptionInput[],
  bundles: Bundles,
  policy: PolicyContext,
): ScenarioComputation {
  const { doc: targetDoc, scenario } = target.input;
  const options = inputs.map((option): ComputedOption => {
    const { optionKey, kind, label } = option;
    const versionId = option.versionId === undefined ? {} : { versionId: option.versionId };
    if (option.doc === null) {
      const { blocked } = option;
      const stale = blocked.requirementRev !== target.requirementRev;
      return {
        optionKey,
        kind,
        label,
        ...versionId,
        patch: null,
        input: null,
        inputHash: null,
        result: null,
        blocked: { ...blocked, stale },
        notes: stale ? ['The requirements changed after this check. Run the swap again'] : [],
      };
    }
    const evaluated = evaluateOption(
      {
        optionKey,
        kind,
        label,
        ...versionId,
        input: {
          doc: {
            ...option.doc,
            workload: targetDoc.workload,
            constraints: targetDoc.constraints,
          },
          ...(scenario ? { scenario } : {}),
        },
        patch: option.patch ?? null,
      },
      bundles,
    );
    evaluated.notes = overBudget(validResult(evaluated)) ? ['budget still exceeded'] : [];
    return evaluated;
  });
  const first = options.find((o) => validResult(o));
  return {
    kind: 'compare',
    basisHash: inputHash(target.input, bundles),
    ...compareOptions({
      basis: target,
      options,
      deltas: first
        ? options.filter((o) => o !== first).flatMap((o) => deltasBetween(first, o))
        : [],
      policy,
      bundles,
    }),
  };
}
