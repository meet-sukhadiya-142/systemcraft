import { defaultRawBundles, loadBundles } from '@systemcraft/catalog';
import {
  type ArchitectureDoc,
  type Bundles,
  hashCanonical,
  type OptionInput,
  type PolicyContext,
  type ScenarioBasis,
  type ScenarioComputation,
} from '@systemcraft/domain';
import b3Json from '@systemcraft/domain/fixtures/api/architecture-doc.b3.json' with { type: 'json' };
import i1Json from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import { createBasis, scaling, swap } from '../src/index.js';

const loaded = loadBundles(defaultRawBundles());
if (!loaded.ok) throw new Error('bundles failed to load');
export const bundles: Bundles = loaded.bundles;

export const copy = (doc: unknown): ArchitectureDoc =>
  JSON.parse(JSON.stringify(doc)) as ArchitectureDoc;
export const i1 = (): ArchitectureDoc => copy(i1Json);
export const b3 = (): ArchitectureDoc => copy(b3Json);

export const noPolicy: PolicyContext = {
  requirementRev: null,
  source: 'none',
  capabilities: [],
  traits: [],
  rules: [],
  locks: [],
  knowledgeDigest: '0'.repeat(64),
};

export const basisOf = (doc: ArchitectureDoc, multiplier = 1): ScenarioBasis =>
  createBasis(
    {
      versionId: 'ver_aaaaaaaaaaaaaaaa',
      docHash: hashCanonical(doc),
      requirementRev: null,
      doc,
      surge: { kind: 'surge', multiplier, mode: 'sustained' },
      knowledgeVersion: 'test',
    },
    bundles,
  );

/** App. B.2 question: four ways to survive 3×, each taken from a scale or swap set. */
export function nosqlOptions(): OptionInput[] {
  const basis = basisOf(i1(), 3);
  const scale = scaling(basis, 'db', bundles, noPolicy)!;
  const queue = swap(basis, { edgeId: 'app__db', target: 'queueWorker' }, bundles, noPolicy);
  const dynamo = swap(basis, { nodeId: 'db', target: 'nosql.dynamodb' }, bundles, noPolicy);
  const take = (optionKey: string, set: ScenarioComputation, from: string): OptionInput => {
    const option = set.options.find((o) => o.optionKey === from)!;
    return {
      optionKey,
      kind: option.kind,
      label: option.label,
      ref: { kind: 'scenario_option', scenarioSetId: 'scn_aaaaaaaaaaaaaaaa', optionId: from },
      versionId: basis.versionId,
      patch: option.patch,
      doc: option.input!.doc,
    };
  };
  return [
    take('A', scale, 'vertical'),
    take('B', scale, 'horizontal'),
    take('C', queue, 'swapped_sized'),
    take('D', dynamo, 'swapped_sized'),
  ];
}

export const highAvailability: PolicyContext = {
  ...noPolicy,
  requirementRev: 1,
  source: 'confirmed',
  capabilities: [{ id: 'availability.high', level: 'must', predicateId: 'high_availability' }],
};

/** I1 without its gateway: single-AZ and cheap, or Multi-AZ and dearer. Both meet every target. */
export function policyOptions(): OptionInput[] {
  const cheap = swap(basisOf(i1()), { nodeId: 'gw', target: 'loadBalancer.alb' }, bundles, noPolicy)
    .options[1]!.input!.doc;
  const qualified = copy(cheap);
  qualified.nodes.find((n) => n.id === 'db')!.config['deployment'] = 'multiAzInstance';
  qualified.nodes.find((n) => n.id === 'cache')!.config['replicasPerShard'] = 1;
  return [
    { optionKey: 'A', label: 'Single-AZ', doc: cheap },
    { optionKey: 'B', label: 'Multi-AZ', doc: qualified },
  ].map((o, i) => ({
    ...o,
    kind: 'saved_version' as const,
    ref: { kind: 'version' as const, versionId: `ver_${'ab'[i]!.repeat(16)}` },
    versionId: `ver_${'ab'[i]!.repeat(16)}`,
  }));
}
