import type { ArchitectureDoc, Bundles, PolicyContext, ValidResult } from '@systemcraft/domain';
import type { DesignGraph } from '../graph.js';

/** Everything a predicate may read: the design, its pinned engine result (when verified) and the pinned policy. */
export interface PredicateContext {
  doc: ArchitectureDoc;
  result: ValidResult | null;
  policy: PolicyContext;
  bundles: Bundles;
  g: DesignGraph;
}
