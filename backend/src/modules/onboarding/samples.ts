import i1Doc from '@systemcraft/domain/fixtures/doc.i1.json' with { type: 'json' };
import {
  AppError,
  ArchitectureDoc,
  type InputOrigin,
  type InputOrigins,
  type SampleId,
} from '@systemcraft/domain';

// CONTRACTS §5.4 [GD-5]: a new project starts blank (the I1 workload and constraints as editable defaults) or as a
// copy of a seeded sample. Only I1 exists until ONB-02 adds B3–B6 and B10-01; the others answer 422 E_VALIDATION.

const DEFAULT_WORKLOAD = { rps: 1000, readShare: 0.8, payloadKB: 2 } as const;
const DEFAULT_CONSTRAINTS = {
  monthlyBudgetUsd: 1500,
  maxLatencyMs: 200,
  feasibilityMode: 'no_critical',
} as const;

const ORIGIN_POINTERS = [
  '/workload/rps',
  '/workload/readShare',
  '/workload/payloadKB',
  '/constraints/monthlyBudgetUsd',
  '/constraints/maxLatencyMs',
  '/constraints/feasibilityMode',
] as const;

const SAMPLES: Partial<Record<SampleId, ArchitectureDoc>> = { I1: ArchitectureDoc.parse(i1Doc) };

/** The samples this build can seed and copy (`pnpm samples:load`, `POST /api/projects {sample}`). */
export const SAMPLE_PROJECTS = Object.keys(SAMPLES) as SampleId[];

/** Inputs a sample's source marks as assumed: I1's payload and latency target (A§8.12, Appendix B.1). */
const SAMPLE_ASSUMED: Partial<Record<SampleId, readonly string[]>> = {
  I1: ['/workload/payloadKB', '/constraints/maxLatencyMs'],
};

export type StartingDoc = { doc: ArchitectureDoc; inputOrigins: InputOrigins };

function originsOf(origin: InputOrigin, assumed: readonly string[] = []): InputOrigins {
  return Object.fromEntries(
    ORIGIN_POINTERS.map((pointer) => [pointer, assumed.includes(pointer) ? 'assumed' : origin]),
  );
}

export function blankDoc(projectId: string, name: string, pricingSnapshotId: string): StartingDoc {
  return {
    doc: {
      schemaVersion: '1.0',
      id: projectId,
      name,
      nodes: [],
      edges: [],
      workload: { ...DEFAULT_WORKLOAD },
      constraints: { ...DEFAULT_CONSTRAINTS },
      settings: {
        provider: 'aws',
        region: 'us-east-1',
        pricingSnapshotId,
        availabilityZones: 2,
        freeTier: false,
        purchaseOption: 'onDemand',
      },
      layout: {},
    },
    inputOrigins: originsOf('profile_default'),
  };
}

/** A copy of the seeded document, named after the project and priced with the image's snapshot. */
export function sampleDoc(sample: SampleId, name: string, pricingSnapshotId: string): StartingDoc {
  const seeded = SAMPLES[sample];
  if (seeded === undefined) {
    throw new AppError('E_VALIDATION', `Sample ${sample} is not available yet`, {
      details: [{ field: '/sample' }],
    });
  }
  const doc = structuredClone(seeded);
  return {
    doc: { ...doc, name, settings: { ...doc.settings, pricingSnapshotId } },
    inputOrigins: originsOf('sample', SAMPLE_ASSUMED[sample]),
  };
}
