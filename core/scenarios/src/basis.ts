import {
  type ArchitectureDoc,
  type Bundles,
  canonicalJson,
  hashCanonical,
  type ScenarioBasis,
  sha256Base32,
  type SurgeSpec,
  type Workload,
} from '@systemcraft/domain';
import { VERSION as ENGINE_VERSION } from '@systemcraft/engine';

// The content-addressed basis (CONTRACTS §3.4) that every scenario forks from.

/** Display only: the engine applies the surge itself. A burst shows as one peak at k × the highest regime. */
export function effectiveWorkload(workload: Workload, surge: SurgeSpec | null): Workload {
  if (!surge || surge.multiplier === 1) return workload;
  if (surge.mode === 'sustained') return { ...workload, rps: workload.rps * surge.multiplier };
  return {
    ...workload,
    peak: {
      multiplier: (workload.peak?.multiplier ?? 1) * surge.multiplier,
      durationSec: surge.durationSec ?? workload.peak?.durationSec ?? 900,
      perMonth: 1,
    },
  };
}

export interface BasisFacts {
  versionId: string;
  docHash: string;
  requirementRev: number | null;
  doc: ArchitectureDoc;
  surge: SurgeSpec | null;
  knowledgeVersion: string;
}

export function createBasis(facts: BasisFacts, bundles: Bundles): ScenarioBasis {
  // 1× has one spelling, so returning to it resolves the original ID.
  const surge = facts.surge?.multiplier === 1 ? null : facts.surge;
  const content = {
    versionId: facts.versionId,
    docHash: facts.docHash,
    requirementRev: facts.requirementRev,
    surge,
    input: surge ? { doc: facts.doc, scenario: surge } : { doc: facts.doc },
    effectiveWorkload: effectiveWorkload(facts.doc.workload, surge),
    constraints: facts.doc.constraints,
    versions: {
      engine: ENGINE_VERSION,
      catalog: bundles.catalog.version,
      pricingSnapshot: bundles.pricing.snapshotId,
      assumptions: bundles.assumptions.version,
      knowledge: facts.knowledgeVersion,
    },
  };
  return { basisId: `bas_${sha256Base32(canonicalJson(content))}`, ...content };
}

/** The same version at another load. */
export const atSurge = (
  basis: ScenarioBasis,
  surge: SurgeSpec | null,
  bundles: Bundles,
): ScenarioBasis =>
  createBasis(
    {
      versionId: basis.versionId,
      docHash: basis.docHash,
      requirementRev: basis.requirementRev,
      doc: basis.input.doc,
      surge,
      knowledgeVersion: basis.versions.knowledge,
    },
    bundles,
  );

export const workloadHash = (basis: ScenarioBasis): string =>
  hashCanonical(basis.effectiveWorkload);
