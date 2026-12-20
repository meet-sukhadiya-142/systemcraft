import { loadBundles } from '@systemcraft/catalog';
import { catalogData } from '@systemcraft/catalog/data';
import {
  ArchitectureDoc,
  type Bundles,
  type EngineResult,
  type ValidResult,
} from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/doc.i1.json' with { type: 'json' };

// Shared by the engine tests: the committed Day 1 bundles and the I1 document (A§8.12).

const loaded = loadBundles({ ...catalogData, cards: [] });
if (!loaded.ok) {
  throw new Error(`catalog data failed to load: ${JSON.stringify(loaded.issues)}`);
}
export const bundles: Bundles = loaded.bundles;

export function i1Doc(): ArchitectureDoc {
  return ArchitectureDoc.parse(JSON.parse(JSON.stringify(i1)));
}

export function valid(result: EngineResult): ValidResult {
  if (!result.valid) {
    throw new Error(`expected a valid result, got ${JSON.stringify(result.issues)}`);
  }
  return result;
}
