import {
  type ArchitectureDoc,
  type EngineInput,
  previewBundleSchema,
  type ValidResult,
} from '@systemcraft/domain';
import { evaluate, VERSION } from '@systemcraft/engine';
import { describe, expect, it, vi } from 'vitest';
import { bundles, hundredNodeDoc, i1, previewBundle, valid } from './testing';
import { createPreviewApi, type PolicyChecker } from './previewApi';

const policyStub: PolicyChecker = ({ policy }) => ({
  // A stand-in for module 10's G4 check: coverage follows the confirmed requirement only.
  findings: policy.requirement
    ? [{ source: 'checklist', item: 'CHK-1', severity: 'warn', nodeIds: [], message: 'stub' }]
    : [],
  coverage: policy.requirement
    ? { capabilities: [], mustCoverage: 1, status: 'pass' }
    : { capabilities: [], mustCoverage: 'not_assessed', status: 'not_assessed' },
});

const requirement = {
  rev: 2,
  spec: {
    domain: 'generic' as const,
    summary: 'Checkout',
    capabilities: [],
    stated: [],
    unmapped: [],
    assumptions: [],
  },
  traits: ['payments'],
  source: 'user' as const,
  confirmed: true,
  createdAt: '2026-12-20T10:00:00.000Z',
};

describe('RES-01 preview worker API (CONTRACTS §7)', () => {
  it('check 12: the committed preview-bundle fixture parses and initialises the worker unchanged', async () => {
    expect(previewBundleSchema.safeParse(previewBundle).success).toBe(true);
    const api = createPreviewApi();
    const reply = await api.init(previewBundle);
    expect(reply.engineVersion).toBe(VERSION);
    expect(reply.digests).toEqual({
      catalog: previewBundle.bundles.catalog.digest,
      pricingSnapshot: previewBundle.bundles.pricing.digest,
      assumptions: previewBundle.bundles.assumptions.digest,
      knowledge: previewBundle.knowledge.digest,
    });
    const { result, inputHash } = await api.evaluate({ seq: 1, input: { doc: i1() } });
    // Same bits as the engine on the main thread and on the server.
    expect(result).toEqual(evaluate({ doc: i1() }, bundles));
    expect(inputHash).toBe(valid(result).inputHash);
  });

  it('check 12: a policy-only refresh changes findings but neither inputHash nor resultHash', async () => {
    const engine = vi.fn(evaluate);
    const api = createPreviewApi({ policy: policyStub, engine });
    await api.init(previewBundle);
    const first = await api.evaluate({ seq: 1, input: { doc: i1() } });
    const result = valid(first.result);
    expect(first.coverage?.status).toBe('not_assessed');

    expect(await api.setPolicy({ requirement, traits: requirement.traits })).toEqual({
      policyRev: 1,
    });
    const rechecked = await api.recheckPolicy({ seq: 1, result, doc: i1() });
    expect(rechecked.seq).toBe(1);
    expect(rechecked.coverage?.status).toBe('pass');
    expect(rechecked.findings).toHaveLength(1);
    expect(engine).toHaveBeenCalledTimes(1);

    const again = await api.evaluate({ seq: 2, input: { doc: i1() } });
    expect(again.inputHash).toBe(first.inputHash);
    expect(valid(again.result).resultHash).toBe(result.resultHash);
    expect(again.coverage?.status).toBe('pass');
  });

  it("KNW-09 · module 10's checks run in the worker: G4 for the edited requirement, G5 on confirmed traits", async () => {
    const api = createPreviewApi();
    await api.init(previewBundle);
    const available = {
      ...requirement,
      spec: {
        ...requirement.spec,
        capabilities: [{ id: 'availability.high', level: 'must' as const }],
      },
      traits: ['high_availability'],
    };
    await api.setPolicy({ requirement: available, traits: available.traits });
    const confirmed = await api.evaluate({ seq: 1, input: { doc: i1() } });
    // I1's database is single-AZ: high_availability escalates REL-01 to an error and leaves a coverage gap.
    expect(confirmed.findings.find((f) => f.item === 'REL-01')).toMatchObject({
      severity: 'error',
      nodeIds: ['db'],
    });
    expect(confirmed.coverage).toMatchObject({ status: 'gaps' });

    await api.setPolicy({
      requirement: { ...available, confirmed: false },
      traits: available.traits,
    });
    const draft = await api.recheckPolicy({ seq: 2, result: valid(confirmed.result), doc: i1() });
    expect(draft.findings.find((f) => f.item === 'REL-01')).toMatchObject({ severity: 'warn' });
    expect(draft.coverage).toMatchObject({ status: 'gaps' });
  });

  it('skips a duplicate input hash: a label-only edit never re-runs the engine', async () => {
    const engine = vi.fn(evaluate);
    const api = createPreviewApi({ engine });
    await api.init(previewBundle);
    const doc = i1();
    const first = await api.evaluate({ seq: 1, input: { doc } });
    const relabelled: ArchitectureDoc = {
      ...doc,
      nodes: doc.nodes.map((n) => (n.id === 'db' ? { ...n, label: 'Orders DB' } : n)),
      layout: {},
    };
    const second = await api.evaluate({ seq: 2, input: { doc: relabelled } });
    expect(engine).toHaveBeenCalledTimes(1);
    expect(second.seq).toBe(2);
    expect(second.inputHash).toBe(first.inputHash);
    const changed = await api.evaluate({
      seq: 3,
      input: { doc: { ...doc, workload: { ...doc.workload, rps: 2000 } } },
    });
    expect(engine).toHaveBeenCalledTimes(2);
    expect(changed.inputHash).not.toBe(first.inputHash);
  });

  it('refuses to evaluate before init and rejects a bundle that breaks the contract', async () => {
    const api = createPreviewApi();
    await expect(api.evaluate({ seq: 1, input: { doc: i1() } })).rejects.toThrow(/init/);
    await expect(api.init({ ...previewBundle, bundles: {} } as never)).rejects.toThrow(
      /CONTRACTS §7/,
    );
  });

  it('explains a number from the result it is given, and null for an unknown pointer', async () => {
    const api = createPreviewApi();
    await api.init(previewBundle);
    const result = valid((await api.evaluate({ seq: 1, input: { doc: i1() } })).result);
    const derivation = await api.explain({ result, pointer: '/regimes/baseline/nodes/db/rho' });
    expect(derivation).toMatchObject({ formulaId: 'util.primaryReplica', value: 0.8 });
    expect(await api.explain({ result, pointer: '/nope' })).toBeNull();
  });

  it('previews a surge at each multiplier as a surge scenario of the same document', async () => {
    const api = createPreviewApi();
    await api.init(previewBundle);
    const input: EngineInput = { doc: i1() };
    const reply = await api.surgePreview({ seq: 7, input, multipliers: [1, 3], mode: 'burst' });
    expect(reply.seq).toBe(7);
    const [once, thrice] = reply.results.map((r) => valid(r.result));
    expect(once!.regimes['surge']?.entryRps.offered).toBe(1000);
    expect(thrice!.regimes['surge']?.entryRps.offered).toBe(3000);
    expect(reply.results[1]!.inputHash).toBe(thrice!.inputHash);
    expect(thrice).toEqual(
      evaluate({ doc: i1(), scenario: { kind: 'surge', multiplier: 3, mode: 'burst' } }, bundles),
    );
  });

  // A proxy only: engine time inside the worker API, not commit-to-paint in a browser (the app marks
  // `preview:commit-to-paint:<seq>` for that). The median keeps the check stable on a busy machine.
  it(
    'RES-NFR-01 proxy: worker evaluate on a generated 100-node graph takes under 50 ms',
    { retry: 2 },
    async () => {
      const api = createPreviewApi();
      await api.init(previewBundle);
      const doc = hundredNodeDoc();
      expect(doc.nodes).toHaveLength(100);
      const times: number[] = [];
      let result: ValidResult | null = null;
      // Five warm-up runs let the JIT settle; each run changes RPS so the duplicate-hash skip never applies.
      for (let i = 0; i < 25; i += 1) {
        const reply = await api.evaluate({
          seq: i + 1,
          input: { doc: { ...doc, workload: { ...doc.workload, rps: 1000 + i } } },
        });
        result = valid(reply.result);
        if (i >= 5) times.push(reply.durationMs);
      }
      expect(Object.keys(result!.regimes.baseline.nodes)).toHaveLength(100);
      times.sort((a, b) => a - b);
      const median = times[Math.floor(times.length / 2)]!;
      expect(median).toBeLessThan(50);
    },
  );
});
