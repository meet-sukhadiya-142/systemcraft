import { defaultRawBundles, loadBundles } from '@systemcraft/catalog';
import type {
  ArchitectureDoc,
  Bundles,
  PolicyContext,
  SizingTarget,
  ValidResult,
} from '@systemcraft/domain';
import i1Json from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import { evaluate } from '@systemcraft/engine';

const loaded = loadBundles(defaultRawBundles());
if (!loaded.ok) throw new Error('bundles failed to load');
export const bundles: Bundles = loaded.bundles;

export const copy = <T>(value: unknown): T => JSON.parse(JSON.stringify(value)) as T;
export const i1 = (): ArchitectureDoc => copy(i1Json);

export const noPolicy: PolicyContext = {
  requirementRev: null,
  source: 'none',
  capabilities: [],
  traits: [],
  rules: [],
  locks: [],
  knowledgeDigest: '0'.repeat(64),
};

export const target = (over: Partial<SizingTarget> = {}): SizingTarget => ({
  regimes: [],
  feasibilityMode: 'no_critical',
  enforceBudget: true,
  locks: [],
  ...over,
});

export function run(doc: ArchitectureDoc): ValidResult {
  const result = evaluate({ doc }, bundles);
  if (!result.valid) throw new Error(JSON.stringify(result.issues));
  return result;
}

/** S-B1001 (A§9.8.1): one Fargate pool, 1,000 RPS, 25 ms, $300. Write-only, because the reference costs exclude read egress. */
export function b1001(over: Partial<ArchitectureDoc['constraints']> = {}): ArchitectureDoc {
  const doc = i1();
  const client = doc.nodes.find((n) => n.id === 'client');
  const app = doc.nodes.find((n) => n.id === 'app');
  if (!client || !app) throw new Error('I1 changed');
  return {
    ...doc,
    nodes: [
      { ...client, type: 'client', variant: 'client.partner' },
      { ...app, tier: 'compute.medium', config: { replicas: 2 } },
    ],
    edges: [
      { id: 'client__app', source: 'client', target: 'app', mode: 'sync', carries: 'both' },
    ] as ArchitectureDoc['edges'],
    workload: { ...doc.workload, readShare: 0 },
    constraints: { ...doc.constraints, maxLatencyMs: 25, monthlyBudgetUsd: 300, ...over },
  };
}

export const b1001Space = [
  {
    nodeId: 'app',
    choices: [
      { tier: 'compute.medium', replicas: 2 },
      { tier: 'compute.medium', replicas: 3 },
      { tier: 'compute.large', replicas: 2 },
      { tier: 'compute.large', replicas: 3 },
    ],
  },
];
