import type { ArchitectureDoc, InputOrigins, SampleId } from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import { AppError } from '@systemcraft/domain';

// Start documents (CONTRACTS §5.4): a blank project starts with the I1 workload and constraints as editable
// defaults; samples are copies of the seeded documents. I1 ships now; B3–B6 and B10-01 arrive with their
// modules (EDT-08) and are refused until then rather than approximated.

const BRIEF_FIELDS = [
  '/workload/rps',
  '/workload/readShare',
  '/workload/payloadKB',
  '/constraints/monthlyBudgetUsd',
  '/constraints/maxLatencyMs',
  '/constraints/feasibilityMode',
] as const;

const origins = (origin: 'profile_default' | 'sample'): InputOrigins =>
  Object.fromEntries(BRIEF_FIELDS.map((field) => [field, origin]));

export const AVAILABLE_SAMPLES: readonly SampleId[] = ['I1'];

export function startDocument(
  name: string,
  sample: SampleId | null,
  pricingSnapshotId: string,
): { doc: ArchitectureDoc; inputOrigins: InputOrigins } {
  if (sample === null) {
    const base = i1 as ArchitectureDoc;
    return {
      doc: {
        schemaVersion: '1.0',
        id: 'doc',
        name,
        nodes: [],
        edges: [],
        workload: { ...base.workload },
        constraints: { ...base.constraints },
        settings: { ...base.settings, pricingSnapshotId },
        layout: {},
      },
      inputOrigins: origins('profile_default'),
    };
  }
  if (sample !== 'I1') {
    throw new AppError('E_VALIDATION', `Sample ${sample} is not available yet.`, {
      details: [{ field: '/sample', allowed: AVAILABLE_SAMPLES }],
    });
  }
  const doc = JSON.parse(JSON.stringify(i1)) as ArchitectureDoc;
  return { doc: { ...doc, name }, inputOrigins: origins('sample') };
}
