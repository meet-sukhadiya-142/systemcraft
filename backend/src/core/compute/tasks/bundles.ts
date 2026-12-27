import type { Bundles } from '@systemcraft/domain';
import { loadCatalog } from '../../config/bundles.js';

let loaded: Bundles | undefined;

/**
 * The bundles of this thread, loaded once from the same committed data the main thread verified against
 * bundles.manifest.json at startup. The worker loads them before a task's time limit starts.
 */
export const threadBundles = (): Bundles => (loaded ??= loadCatalog().bundles);
