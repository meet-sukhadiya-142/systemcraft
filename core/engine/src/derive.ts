import type { Derivation } from '@systemcraft/domain';
import { fmt } from './numeric.js';

/** Collects one derivation per reported value, keyed by JSON Pointer into the result (A§8.13). */
export class Derivations {
  readonly entries: Record<string, Derivation> = {};

  add(
    pointer: string,
    formulaId: string,
    expression: string,
    inputs: Record<string, number | string>,
    value: number | string,
  ): void {
    const clean: Record<string, number | string> = {};
    for (const [key, input] of Object.entries(inputs)) {
      clean[key] = typeof input === 'number' && !Number.isFinite(input) ? 'unstable' : input;
    }
    this.entries[pointer] = {
      formulaId,
      expression,
      inputs: clean,
      value: typeof value === 'number' && !Number.isFinite(value) ? fmt(value) : value,
    };
  }
}
