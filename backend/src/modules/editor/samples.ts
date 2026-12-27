import type { ArchitectureDoc, InputOrigins, SampleId } from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import b3 from '@systemcraft/domain/fixtures/api/architecture-doc.b3.json' with { type: 'json' };
import b4 from '@systemcraft/domain/fixtures/api/architecture-doc.b4.json' with { type: 'json' };
import b5 from '@systemcraft/domain/fixtures/api/architecture-doc.b5.json' with { type: 'json' };
import b6 from '@systemcraft/domain/fixtures/api/architecture-doc.b6.json' with { type: 'json' };
import { AppError, type RequirementSpec, type TraitId } from '@systemcraft/domain';
import { SAMPLE_REQUIREMENTS } from '@systemcraft/knowledge';

// Start documents (CONTRACTS §5.4): a blank project starts with the I1 workload and constraints as editable
// defaults; samples are copies of the seeded documents (I1 and the Appendix B samples B3–B6). B10-01 arrives
// with module 18 and is refused until then rather than approximated. B3–B6 also carry their confirmed requirement
// (module 10 §2.9); I1 has none (GD-22).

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
): {
  doc: ArchitectureDoc;
  inputOrigins: InputOrigins;
  requirement?: { spec: RequirementSpec; traits: TraitId[] };
} {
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
  const requirement = Object.hasOwn(SAMPLE_REQUIREMENTS, sample)
    ? SAMPLE_REQUIREMENTS[sample]
    : undefined;
  return {
    doc: { ...doc, name, settings: { ...doc.settings, pricingSnapshotId } },
    inputOrigins: origins('sample'),
    ...(requirement
      ? {
          requirement: { spec: structuredClone(requirement.spec), traits: [...requirement.traits] },
        }
      : {}),
  };
}

/**
 * The disclosed generic design an Architect job "from numbers" starts from (A§10.8): the B.1 topology with the given
 * workload and targets. Its other settings stay the sample's, so the cache hit ratio is marked as assumed.
 */
export function genericDesign(
  workload: ArchitectureDoc['workload'],
  constraints: ArchitectureDoc['constraints'],
  pricingSnapshotId: string,
): { doc: ArchitectureDoc; inputOrigins: InputOrigins } {
  const base = i1 as ArchitectureDoc;
  const cache = base.nodes.findIndex((n) => n.type === 'cache');
  return {
    doc: {
      ...base,
      name: 'Generic web application',
      workload,
      constraints,
      settings: { ...base.settings, pricingSnapshotId },
    },
    inputOrigins: {
      ...Object.fromEntries(BRIEF_FIELDS.map((field) => [field, 'user'])),
      [`/nodes/${cache}/config/hitRatio`]: 'assumed',
    },
  };
}
