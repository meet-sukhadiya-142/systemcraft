import type { ArchitectureDoc, InputOrigins, SampleId } from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import b3 from '@systemcraft/domain/fixtures/api/architecture-doc.b3.json' with { type: 'json' };
import b4 from '@systemcraft/domain/fixtures/api/architecture-doc.b4.json' with { type: 'json' };
import b5 from '@systemcraft/domain/fixtures/api/architecture-doc.b5.json' with { type: 'json' };
import b6 from '@systemcraft/domain/fixtures/api/architecture-doc.b6.json' with { type: 'json' };
import { AppError } from '@systemcraft/domain';

// Start documents (CONTRACTS §5.4): a blank project starts with the I1 workload and constraints as editable
// defaults; samples are copies of the seeded documents (I1 and the Appendix B samples B3–B6). B10-01 arrives
// with module 18 and is refused until then rather than approximated.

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

const SAMPLES: Partial<Record<SampleId, unknown>> = { I1: i1, B3: b3, B4: b4, B5: b5, B6: b6 };

export const AVAILABLE_SAMPLES = Object.keys(SAMPLES) as readonly SampleId[];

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
  const seeded = SAMPLES[sample];
  if (seeded === undefined) {
    throw new AppError('E_VALIDATION', `Sample ${sample} is not available yet.`, {
      details: [{ field: '/sample', allowed: AVAILABLE_SAMPLES }],
    });
  }
  const doc = JSON.parse(JSON.stringify(seeded)) as ArchitectureDoc;
  return {
    doc: { ...doc, name, settings: { ...doc.settings, pricingSnapshotId } },
    inputOrigins: origins('sample'),
  };
}
