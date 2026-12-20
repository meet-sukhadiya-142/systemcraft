import type {
  AssumptionsBundle,
  Card,
  CatalogBundle,
  KnowledgeSubset,
  PricingSnapshot,
  VariantDef,
} from '@systemcraft/domain';
import {
  manifestFor,
  repositoryBundleSource,
  verifyBundles,
  type LoadedBundles,
  type VerifiedBundles,
} from '../../src/config/bundles.js';
import { canonicalJson, sha256Hex } from '../../src/services/hash.js';

// The server tests run on the repository bundles: E1's loadBundles over the committed D1 data, with the Day 1
// stand-ins of config/bundles.ts. The labelled fixture bundles (`*-fixture-d1`) below satisfy the domain schemas but
// are not that data; they serve only the tests that need what the D1 bundles lack: a family card (none before
// E4-D2-04), a selectable variant (none before D2 prices and cards) and the engine double's stored derivation, which
// cites their capacity entry (see engine.ts).

let repository: Promise<VerifiedBundles> | undefined;

/** The repository bundles, loaded once per test file and verified against their own manifest. */
export function repositoryBundles(): Promise<VerifiedBundles> {
  repository ??= repositoryBundleSource
    .load()
    .then((loaded) => verifyBundles(loaded, manifestFor(loaded)));
  return repository;
}

export const FIXTURE_SNAPSHOT_ID = 'org-chart-2026-12-18';
const RETRIEVED_AT = '2026-12-18';

function digestOf(body: object): string {
  return sha256Hex(canonicalJson(body));
}

function variant(id: VariantDef['id'], label: string): VariantDef {
  return {
    id,
    family: 'compute',
    label,
    provider: 'aws',
    capabilityLevel: 'CL1',
    priority: 'P0',
    archetype: 'source',
    role: 'entry',
    elasticity: 'per-request',
    durability: 'ephemeral',
    configSchema: {},
    defaults: {},
    features: [],
    limits: {},
    latency: { lfMs: 1, model: 'delay' },
    meters: [],
    costExclusions: [],
    cardId: 'card.compute.fixture',
    fixture: true,
  };
}

function catalogBundle(): CatalogBundle {
  const body = {
    version: 'cat-fixture-d1',
    families: [{ id: 'compute', label: 'Compute', group: 'Compute', order: 1 }],
    variants: [variant('compute.fixtureA', 'Fixture A'), variant('compute.fixtureB', 'Fixture B')],
    tiers: [],
    capacity: [
      {
        variant: 'compute.fixtureA' as const,
        dimension: 'rps',
        value: 1000,
        unit: 'requests/s',
        scope: 'instance' as const,
        sourceType: 'organiser_assumption' as const,
        rationale: 'Fixture value',
        retrievedAt: RETRIEVED_AT,
      },
    ],
    latency: [
      {
        variant: 'compute.fixtureA' as const,
        lfMs: 1,
        model: 'delay' as const,
        baseMs: 1,
        sourceType: 'organiser_assumption' as const,
        retrievedAt: RETRIEVED_AT,
      },
    ],
    swapMatrix: [],
    moves: [],
    edgeRules: [],
  };
  return { ...body, digest: digestOf(body) };
}

function pricingBundle(): PricingSnapshot & { digest: string } {
  const body: PricingSnapshot = {
    snapshotId: FIXTURE_SNAPSHOT_ID,
    provider: 'aws',
    region: 'us-east-1',
    currency: 'USD',
    retrievedAt: RETRIEVED_AT,
    effectiveDate: RETRIEVED_AT,
    sources: [],
    prices: [],
  };
  return { ...body, digest: digestOf(body) };
}

function assumptionsBundle(): AssumptionsBundle {
  const body = {
    version: 'asm-fixture-d1',
    entries: [
      {
        key: 'fixture.readShare',
        value: 0.8,
        type: 'Default' as const,
        usedFor: 'Server tests',
        rationale: 'Fixture value',
      },
    ],
  };
  return { ...body, digest: digestOf(body) };
}

function knowledgeSubset(): KnowledgeSubset {
  const body = { traits: [], rules: [], capabilities: [], checklist: [] };
  return { ...body, digest: digestOf(body) };
}

export const FIXTURE_CARD: Card = {
  cardId: 'card.compute.fixture',
  kind: 'component',
  family: 'compute',
  variants: ['compute.fixtureA', 'compute.fixtureB'],
  title: 'Fixture compute',
  aliases: [],
  profile: 'Fixture card for server tests.',
  facts: [],
  author: 'E4',
  reviewer: 'E1',
  version: 'kn-fixture-d1',
  lastChecked: RETRIEVED_AT,
};

export function fixtureLoadedBundles(): LoadedBundles {
  return {
    engineVersion: 'engine-fixture-d1',
    bundles: {
      catalog: catalogBundle(),
      pricing: pricingBundle(),
      assumptions: assumptionsBundle(),
    },
    selectable: new Set(['compute.fixtureA']),
    palettePrices: [
      {
        variant: 'compute.fixtureA',
        tier: null,
        basis: 'per request',
        monthlyMicroUsd: null,
        sources: [],
        missingPriceIds: ['price.fixtureA'],
      },
    ],
    formulas: [],
    knowledge: { version: 'kn-fixture-d1', subset: knowledgeSubset(), cards: [FIXTURE_CARD] },
    prompts: { version: 'prompts-fixture-d1' },
  };
}

export function fixtureBundles(): VerifiedBundles {
  const loaded = fixtureLoadedBundles();
  return verifyBundles(loaded, manifestFor(loaded));
}
