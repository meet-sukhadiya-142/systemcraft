import type {
  Bundles,
  ComputedOption,
  EngineInput,
  OptionKind,
  OptionPatch,
  ScenarioSpec,
  SizingResult,
  ValidResult,
} from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import { inputHash } from '@systemcraft/optimizer';

export interface OptionFacts {
  optionKey: string;
  kind: OptionKind;
  label: string;
  input: EngineInput;
  patch: OptionPatch | null;
  spec?: ScenarioSpec;
  versionId?: string;
  sizing?: SizingResult;
  notes?: string[];
}

export function evaluateOption(facts: OptionFacts, bundles: Bundles): ComputedOption {
  const { sizing, notes, input, ...rest } = facts;
  const result = evaluate(input, bundles);
  return {
    ...rest,
    input,
    inputHash: inputHash(input, bundles),
    result,
    ...(sizing
      ? { sizing: { status: sizing.status, coverage: sizing.coverage, failed: sizing.failed } }
      : {}),
    notes: notes ?? [],
  };
}

export const validResult = (option: ComputedOption): ValidResult | null =>
  option.result?.valid ? option.result : null;

export const totalOf = (result: ValidResult | null): number | null =>
  result?.cost.status === 'AVAILABLE' ? result.cost.totalMicroUsd : null;

export const overBudget = (result: ValidResult | null): boolean =>
  result?.verdict.checks.some((c) => c.check === 'budget' && c.status === 'FAIL') ?? false;
