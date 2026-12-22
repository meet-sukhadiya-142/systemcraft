import type { ArchitectureDoc, Bundles, EngineResult } from '@systemcraft/domain';
import * as Comlink from 'comlink';
import { create } from 'zustand';
import type { EngineWorkerApi } from '@/workers/engine.worker';

// Preview scheduling (RES-01, module 05 stand-in): one evaluation in flight and at most one pending.
// A newer request replaces the pending one, and a response for an older sequence number is dropped.

export type PreviewStatus = 'idle' | 'loading' | 'running' | 'ready' | 'error';

interface PreviewState {
  status: PreviewStatus;
  result: EngineResult | null;
  ms: number | null;
  error: string | null;
  seq: number;
}

export const usePreview = create<PreviewState>(() => ({
  status: 'idle',
  result: null,
  ms: null,
  error: null,
  seq: 0,
}));

let worker: Comlink.Remote<EngineWorkerApi> | null = null;
let raw: Worker | null = null;
let ready: Promise<void> | null = null;
let readyDigest: string | null = null;
let inFlight = false;
let pending: { seq: number; doc: ArchitectureDoc } | null = null;
let nextSeq = 0;

/** Starts (or re-seeds) the worker with a preview bundle; cheap when the digest is unchanged. */
export function initPreview(digest: string, bundles: Bundles) {
  if (typeof Worker === 'undefined') return;
  if (readyDigest === digest && ready) return;
  if (!raw) {
    raw = new Worker(new URL('../../workers/engine.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker = Comlink.wrap<EngineWorkerApi>(raw);
  }
  readyDigest = digest;
  ready = worker!.init(bundles);
  usePreview.setState({ status: 'loading' });
  if (pending && !inFlight) void drain();
}

/** Queues an evaluation of `doc`; only the newest request is kept while one runs. */
export function requestPreview(doc: ArchitectureDoc) {
  nextSeq += 1;
  pending = { seq: nextSeq, doc };
  if (!inFlight) void drain();
}

async function drain() {
  if (!worker || !ready) return;
  inFlight = true;
  try {
    try {
      await ready;
    } catch (error) {
      usePreview.setState({
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
      });
      return;
    }
    while (pending) {
      const job = pending;
      pending = null;
      usePreview.setState({ status: 'running' });
      try {
        const { result, ms } = await worker.evaluate({ doc: job.doc });
        if (job.seq === nextSeq)
          usePreview.setState({ status: 'ready', result, ms, error: null, seq: job.seq });
      } catch (error) {
        if (job.seq === nextSeq) {
          usePreview.setState({
            status: 'error',
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }
  } finally {
    inFlight = false;
  }
}

export function resetPreview() {
  pending = null;
  usePreview.setState({
    status: readyDigest ? 'loading' : 'idle',
    result: null,
    ms: null,
    error: null,
  });
}
