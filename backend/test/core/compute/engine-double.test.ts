import { describe, expect, it } from 'vitest';
import { ArchitectureDoc, ValidResult } from '@systemcraft/domain';
import doc from '@systemcraft/domain/fixtures/doc.i1.json' with { type: 'json' };
import { labelledTestBundles } from '../../support/bundles.js';
import { engineDouble } from '../../support/engine.js';

// Keeps the test double honest: its results must satisfy the same contract as the engine's.

describe('engine double', () => {
  it('produces a contract-valid unpriced result for I1', () => {
    const { bundles } = labelledTestBundles();
    const result = engineDouble.evaluate({ doc: ArchitectureDoc.parse(doc) }, bundles);
    expect(ValidResult.safeParse(result).success).toBe(true);
  });
});
