import type { Bundles, EngineResult } from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import * as Comlink from 'comlink';

// The browser preview (RES-01): the same pure engine as the server, fed the server's preview bundle.

let bundles: Bundles | null = null;

const api = {
  init(next: Bundles) {
    bundles = next;
  },
  evaluate(input: unknown): { result: EngineResult; ms: number } {
    if (!bundles) throw new Error('The engine worker has no bundle yet');
    const started = performance.now();
    const result = evaluate(input, bundles);
    return { result, ms: performance.now() - started };
  },
};

export type EngineWorkerApi = typeof api;
Comlink.expose(api);
