import type {
  ArchitectureDoc,
  EngineInput,
  PreviewBundle,
  SurgeSpec,
  ValidResult,
  WhatIfPatch,
} from '@systemcraft/domain';
import { create } from 'zustand';
import type { PreviewPolicy, PreviewWorkerApi } from '@/workers/previewApi';
import {
  connectWorker,
  createPreviewClient,
  INITIAL_PREVIEW_STATE,
  type PreviewState,
} from '@/workers/previewClient';

// The editor's preview (RES-01): one store and one worker client for the whole app. Panels read the
// store; the editor feeds it every committed edit.

export type { PreviewState, PreviewStatus } from '@/workers/previewClient';
export type { PreviewPolicy } from '@/workers/previewApi';
export { markPreviewPaint } from '@/workers/previewClient';

export const usePreview = create<PreviewState>(() => INITIAL_PREVIEW_STATE);

let connect: () => PreviewWorkerApi = connectWorker;
const client = createPreviewClient({ store: usePreview, connect: () => connect() });

/** Tests and other hosts without Web Workers run the same API in-process. */
export const setPreviewConnector = (next: () => PreviewWorkerApi) => void (connect = next);

/** Loads the unchanged body of GET /api/preview-bundle into the worker, once per digest. */
export const initPreview = (bundle: PreviewBundle) => client.init(bundle);
/** Compares the worker's bundle digests with GET /api/meta. */
export const checkPreviewDigests = (digests: Record<string, string>) =>
  client.checkDigests(digests);
/** `preview.typingDebounceMs` from `/api/meta` (module 04 P-6). */
export const setPreviewTypingDebounce = (ms: number) => client.setTypingDebounce(ms);
/** A committed edit goes out at once; `{ typing: true }` waits for a short pause (50 ms default). */
export const requestPreview = (doc: ArchitectureDoc, options?: { typing?: boolean }) =>
  client.request(doc, options);
/** The scenario bar's load: every later preview runs at it; null returns to the saved workload. */
export const setPreviewSurge = (surge: SurgeSpec | null) => client.setSurge(surge);
/** A failure test: every later preview runs with it, at the bar's load; null ends it. */
export const setPreviewFailure = (patch: WhatIfPatch | null) => client.setFailure(patch);
/** Evaluates one input in the worker without changing the preview. */
export const evaluatePreview = (input: EngineInput) => client.evaluate(input);
export const flushPreview = () => client.flush();
export const resetPreview = () => client.reset();
/** The confirmed requirement or traits changed: G4 and G5 only, the engine result stays (RES-FR-04). */
export const setPreviewPolicy = (policy: PreviewPolicy) => client.setPolicy(policy);
export const explainPreview = (result: ValidResult, pointer: string) =>
  client.explain(result, pointer);
export const surgePreview = (
  doc: ArchitectureDoc,
  multipliers: number[],
  mode: 'sustained' | 'burst',
) => client.surge(doc, multipliers, mode);

/**
 * Why reports and the Architect cannot run on this edit, or null when they can (RES-FR-05): they need a
 * valid result for the current document.
 */
export function selectPreviewBlocked(s: PreviewState): string | null {
  if (s.status === 'invalid') return 'Fix the issues first: this design does not validate.';
  if (s.status === 'error') return 'The engine preview failed; reload the page.';
  if (!s.result?.valid || s.status === 'running' || s.status === 'loading') {
    return 'Waiting for the engine result.';
  }
  return null;
}

export const usePreviewBlocked = () => usePreview(selectPreviewBlocked);
