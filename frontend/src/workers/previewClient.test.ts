import type { ArchitectureDoc } from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand/vanilla';
import { i1, previewBundle, valid } from './testing';
import { createPreviewApi, type PolicyChecker, type PreviewWorkerApi } from './previewApi';
import {
  createPreviewClient,
  INITIAL_PREVIEW_STATE,
  mismatchedDigests,
  type PreviewState,
} from './previewClient';

const withRps = (rps: number, base: ArchitectureDoc = i1()): ArchitectureDoc => ({
  ...base,
  workload: { ...base.workload, rps },
});

const policyStub: PolicyChecker = ({ policy }) => ({
  findings: policy.requirement
    ? [{ source: 'checklist', item: 'CHK-1', severity: 'warn', nodeIds: ['db'], message: 'stub' }]
    : [],
  coverage: policy.requirement ? { capabilities: [], mustCoverage: 1, status: 'pass' } : null,
});

/** The real worker API, with every evaluation taking `delayMs` of (fake) time. */
function slowApi(delayMs: number, policy?: PolicyChecker) {
  const engine = vi.fn(evaluate);
  const real = createPreviewApi({ engine, policy });
  let concurrent = 0;
  const seen = { maxConcurrent: 0, seqs: [] as number[] };
  const api: PreviewWorkerApi = {
    ...real,
    async evaluate(req) {
      concurrent += 1;
      seen.maxConcurrent = Math.max(seen.maxConcurrent, concurrent);
      seen.seqs.push(req.seq);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      try {
        return await real.evaluate(req);
      } finally {
        concurrent -= 1;
      }
    },
  };
  return { api, engine, seen };
}

function setup(delayMs = 10, policy?: PolicyChecker) {
  const store = createStore<PreviewState>()(() => INITIAL_PREVIEW_STATE);
  const worker = slowApi(delayMs, policy);
  const client = createPreviewClient({ store, connect: () => worker.api });
  const shownRps: number[] = [];
  store.subscribe((s, prev) => {
    if (s.result !== prev.result && s.result?.valid) shownRps.push(s.result.inputs.workload.rps);
  });
  return { store, client, ...worker, shownRps };
}

const settle = () => vi.advanceTimersByTimeAsync(1000);

describe('RES-01 preview client', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('typing in RPS for 2 s never queues more than one pending evaluation', async () => {
    const { client, store, seen } = setup(100);
    await client.init(previewBundle);
    client.request(withRps(1000));
    let maxPending = 0;
    let maxInFlight = 0;
    // A keystroke every 40 ms: faster than the 50 ms debounce, so nothing goes out while typing.
    for (let t = 0; t < 2000; t += 40) {
      client.request(withRps(1000 + t), { typing: true });
      await vi.advanceTimersByTimeAsync(40);
      maxPending = Math.max(maxPending, client.debug().pending);
      maxInFlight = Math.max(maxInFlight, client.debug().inFlight);
    }
    client.flush();
    await settle();
    expect(maxPending).toBeLessThanOrEqual(1);
    expect(maxInFlight).toBeLessThanOrEqual(1);
    expect(seen.maxConcurrent).toBe(1);
    expect(client.debug().evaluations).toBe(2);
    expect(valid(store.getState().result!).inputs.workload.rps).toBe(1000 + 1960);
  });

  it('a keystroke slower than the debounce against a slow worker still keeps one pending', async () => {
    const { client, store, seen } = setup(100);
    await client.init(previewBundle);
    let maxPending = 0;
    for (let t = 0; t < 2000; t += 60) {
      client.request(withRps(2000 + t), { typing: true });
      await vi.advanceTimersByTimeAsync(60);
      maxPending = Math.max(maxPending, client.debug().pending);
    }
    await settle();
    expect(maxPending).toBe(1);
    expect(seen.maxConcurrent).toBe(1);
    // Superseded edits were never evaluated.
    expect(client.debug().evaluations).toBeLessThan(Math.ceil(2000 / 60));
    expect(valid(store.getState().result!).inputs.workload.rps).toBe(2000 + 1980);
  });

  it('a commit flushes the debounced edit at once', async () => {
    const { client, seen } = setup(5);
    await client.init(previewBundle);
    client.request(withRps(1500), { typing: true });
    expect(client.debug().typing).toBe(true);
    client.request(withRps(1600));
    expect(client.debug().typing).toBe(false);
    await settle();
    expect(seen.seqs).toHaveLength(1);
  });

  it('drops stale replies: an older edit is never shown once a newer one exists', async () => {
    const { client, store, shownRps } = setup(50);
    await client.init(previewBundle);
    client.request(withRps(1000));
    client.request(withRps(1100));
    client.request(withRps(1200));
    await settle();
    expect(shownRps).toEqual([1200]);
    expect(client.debug().dropped).toBe(1);
    expect(store.getState().status).toBe('ready');
  });

  it('skips a duplicate input: the same document is never sent twice', async () => {
    const { client, store, engine, seen } = setup(5);
    await client.init(previewBundle);
    client.request(i1());
    await settle();
    const shown = store.getState().result;
    client.request(i1());
    await settle();
    expect(seen.seqs).toHaveLength(1);
    expect(client.debug().skipped).toBe(1);

    // A label is not in the hash: the worker answers from its last run, and the screen keeps its objects.
    const doc = i1();
    doc.nodes[5]!.label = 'Orders DB';
    client.request(doc);
    await settle();
    expect(seen.seqs).toHaveLength(2);
    expect(engine).toHaveBeenCalledTimes(1);
    expect(store.getState().result).toBe(shown);
  });

  it('returning to the result on screen drops the edit in flight', async () => {
    const { client, store, shownRps } = setup(50);
    await client.init(previewBundle);
    client.request(withRps(1000));
    await settle();
    client.request(withRps(1300));
    client.request(withRps(1000));
    await settle();
    expect(shownRps).toEqual([1000]);
    expect(client.debug().dropped).toBe(1);
    expect(store.getState().status).toBe('ready');
  });

  it('queues edits made before init and evaluates the newest once the bundle loads', async () => {
    const { client, store, seen } = setup(5);
    client.request(withRps(1000));
    client.request(withRps(1400));
    expect(seen.seqs).toHaveLength(0);
    await client.init(previewBundle);
    await settle();
    expect(seen.seqs).toHaveLength(1);
    expect(valid(store.getState().result!).inputs.workload.rps).toBe(1400);
  });

  it('an invalid graph sets status invalid and keeps the last valid result, labelled stale', async () => {
    const { client, store } = setup(5);
    await client.init(previewBundle);
    const good = i1();
    client.request(good);
    await settle();
    const first = store.getState().lastValid;
    client.request({ ...good, workload: { ...good.workload, readShare: 1.5 } });
    await settle();
    let s = store.getState();
    expect(s.status).toBe('invalid');
    expect(s.result?.valid).toBe(false);
    expect(s.stale).toBe(true);
    expect(s.lastValid).toBe(first);

    client.request(withRps(1200));
    await settle();
    s = store.getState();
    expect(s.status).toBe('ready');
    expect(s.stale).toBe(false);
    expect(s.previousValid).toBe(first);
  });

  it('a requirement-only edit refreshes findings and coverage without re-running the engine', async () => {
    const { client, store, engine } = setup(5, policyStub);
    await client.init(previewBundle);
    client.request(i1());
    await settle();
    const before = store.getState();
    expect(before.coverage).toBeNull();

    await client.setPolicy({
      requirement: {
        rev: 1,
        spec: {
          domain: 'generic',
          summary: 'Checkout',
          capabilities: [],
          stated: [],
          unmapped: [],
          assumptions: [],
        },
        traits: [],
        source: 'user',
        confirmed: true,
        createdAt: '2026-12-20T10:00:00.000Z',
      },
      traits: [],
    });
    await settle();
    const after = store.getState();
    expect(after.coverage?.status).toBe('pass');
    expect(after.findings).toHaveLength(1);
    expect(after.policyRev).toBe(1);
    expect(after.inputHash).toBe(before.inputHash);
    expect(after.result).toBe(before.result);
    expect(valid(after.result!).resultHash).toBe(valid(before.result!).resultHash);
    expect(engine).toHaveBeenCalledTimes(1);
  });

  it('initialises once per digest; another digest drops older replies and re-runs the newest edit', async () => {
    const { client, seen, store } = setup(50);
    await client.init(previewBundle);
    await client.init(previewBundle);
    client.request(withRps(1000));
    await vi.advanceTimersByTimeAsync(10);
    await client.init({ ...previewBundle, digest: 'next' });
    await settle();
    expect(seen.seqs).toHaveLength(2);
    expect(client.debug().dropped).toBe(1);
    expect(valid(store.getState().result!).inputs.workload.rps).toBe(1000);
  });

  it('flags engine data out of date when the worker digests differ from /api/meta', async () => {
    const { client, store } = setup();
    client.checkDigests({ catalog: 'stale', pricingSnapshot: 'x', assumptions: 'y' });
    await client.init(previewBundle);
    expect(store.getState().mismatchedDigests).toEqual([
      'assumptions',
      'catalog',
      'knowledge',
      'pricingSnapshot',
    ]);
    const { catalog, pricing, assumptions } = previewBundle.bundles;
    client.checkDigests({
      catalog: catalog.digest,
      pricingSnapshot: pricing.digest,
      assumptions: assumptions.digest,
      knowledge: previewBundle.knowledge.digest,
    });
    expect(store.getState().mismatchedDigests).toEqual([]);
    expect(mismatchedDigests({ catalog: 'a' }, null)).toEqual([]);
  });

  it('reset drops a late reply for the previous project', async () => {
    const { client, store } = setup(50);
    await client.init(previewBundle);
    client.request(withRps(1000));
    client.reset();
    await settle();
    expect(store.getState().result).toBeNull();
    expect(store.getState().status).toBe('idle');
  });

  it('after a reset, the same document is evaluated again rather than skipped as the one in flight', async () => {
    // Opening a project: loading the document requests it, then the editor resets and requests it again.
    const { client, store, seen } = setup(50);
    await client.init(previewBundle);
    client.request(i1());
    client.reset();
    client.request(i1());
    await settle();
    expect(store.getState().status).toBe('ready');
    expect(valid(store.getState().result!).inputs.workload.rps).toBe(1000);
    expect(seen.seqs).toHaveLength(2);
    expect(client.debug().dropped).toBe(1);
  });

  const at3 = { kind: 'surge', multiplier: 3, mode: 'sustained' } as const;
  const hashesAt1 = () => {
    const { inputHash, resultHash } = valid(evaluate({ doc: i1() }, previewBundle.bundles));
    return { inputHash, resultHash };
  };

  it('S-I1: 1× → 3× → 5× → 1× surges the saved design and returns its original hash', async () => {
    const { client, store } = setup();
    await client.init(previewBundle);
    client.request(i1());
    await settle();
    const app = () => valid(store.getState().result!).regimes.baseline.nodes.app!.rho;
    expect(app()).toBe(0.5);
    for (const [multiplier, rho] of [
      [3, 1.5],
      [5, 2.5],
    ] as const) {
      client.setSurge({ ...at3, multiplier });
      await settle();
      expect(app()).toBe(rho);
      // The server verifies a saved version at 1×, so the hashes it is compared with stay at 1×.
      expect(store.getState().baseHashes).toEqual(hashesAt1());
      expect(store.getState().inputHash).not.toBe(hashesAt1().inputHash);
    }
    client.setSurge(null);
    await settle();
    expect(store.getState().inputHash).toBe(hashesAt1().inputHash);
    expect(app()).toBe(0.5);
  });

  it('an edit during a surge is evaluated at the surge, and reset returns to 1×', async () => {
    const { client, store } = setup();
    await client.init(previewBundle);
    client.request(i1());
    client.setSurge(at3);
    client.request(withRps(500));
    await settle();
    expect(valid(store.getState().result!).regimes.baseline.nodes.app!.rho).toBe(0.75);
    client.reset();
    client.request(i1());
    await settle();
    expect(store.getState().surge).toBeNull();
    expect(store.getState().inputHash).toBe(hashesAt1().inputHash);
  });

  it('returning to the shown load while its 1× hashes are computed does not stay running', async () => {
    const { client, store } = setup(50);
    await client.init(previewBundle);
    client.request(i1());
    await settle();
    client.setSurge(at3);
    await vi.advanceTimersByTimeAsync(60);
    client.setSurge({ ...at3, multiplier: 5 });
    client.setSurge(at3);
    await settle();
    expect(store.getState().status).toBe('ready');
    expect(valid(store.getState().result!).regimes.baseline.nodes.app!.rho).toBe(1.5);
    expect(store.getState().baseHashes).toEqual(hashesAt1());
  });
});
