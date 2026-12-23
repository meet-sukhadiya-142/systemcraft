import { defaultRawBundles, loadBundles } from '@systemcraft/catalog';
import type { ArchitectureDoc, Bundles, EngineResult, ValidResult } from '@systemcraft/domain';
import i1Json from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import { evaluate } from '../src/index.js';

const loaded = loadBundles(defaultRawBundles());
if (!loaded.ok) throw new Error('bundles failed to load');
export const bundles: Bundles = loaded.bundles;

export const i1 = (): ArchitectureDoc => JSON.parse(JSON.stringify(i1Json)) as ArchitectureDoc;

export function valid(result: EngineResult): ValidResult {
  if (!result.valid) throw new Error(`expected a valid result: ${JSON.stringify(result.issues)}`);
  return result;
}

export const run = (doc: ArchitectureDoc, b: Bundles = bundles): ValidResult =>
  valid(evaluate({ doc }, b));

export const node = (doc: ArchitectureDoc, id: string) => {
  const found = doc.nodes.find((n) => n.id === id);
  if (!found) throw new Error(`no node ${id}`);
  return found;
};

/** I1 without the API Gateway: clients enter at the internet-facing ALB. */
export function albOnly(): ArchitectureDoc {
  const doc = i1();
  doc.nodes = doc.nodes.filter((n) => n.id !== 'gw');
  doc.edges = doc.edges.filter((e) => e.source !== 'gw' && e.target !== 'gw');
  doc.edges.push({
    id: 'client__lb',
    source: 'client',
    target: 'lb',
    mode: 'sync',
    carries: 'both',
  } as ArchitectureDoc['edges'][number]);
  return doc;
}
