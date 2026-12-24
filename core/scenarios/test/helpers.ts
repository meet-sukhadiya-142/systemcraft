import { defaultRawBundles, loadBundles } from '@systemcraft/catalog';
import {
  type ArchitectureDoc,
  type Bundles,
  hashCanonical,
  type PolicyContext,
  type ScenarioBasis,
} from '@systemcraft/domain';
import b3Json from '@systemcraft/domain/fixtures/api/architecture-doc.b3.json' with { type: 'json' };
import i1Json from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import { createBasis } from '../src/index.js';

const loaded = loadBundles(defaultRawBundles());
if (!loaded.ok) throw new Error('bundles failed to load');
export const bundles: Bundles = loaded.bundles;

const copy = (doc: unknown): ArchitectureDoc => JSON.parse(JSON.stringify(doc)) as ArchitectureDoc;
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
