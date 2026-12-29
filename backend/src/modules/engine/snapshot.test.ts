import { AppError, type ArchitectureDoc } from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { checkPricingSnapshot } from './snapshot.js';

const doc = (pricingSnapshotId: string) => {
  const d = JSON.parse(JSON.stringify(i1)) as ArchitectureDoc;
  d.settings.pricingSnapshotId = pricingSnapshotId;
  return d;
};

describe('ENG-07 POST /api/engine/runs checks the pricing snapshot', () => {
  it('ENG-07: an unknown snapshot is refused with E_BUNDLE_MISSING (422) naming the field', () => {
    let thrown: unknown;
    try {
      checkPricingSnapshot(doc('no-such-snapshot-2099'), 'org-chart-2026-12-18');
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(AppError);
    expect(thrown).toMatchObject({
      code: 'E_BUNDLE_MISSING',
      details: [{ field: '/doc/settings/pricingSnapshotId', expected: 'org-chart-2026-12-18' }],
    });
  });

  it('ENG-07: the carried snapshot passes', () => {
    expect(() =>
      checkPricingSnapshot(doc('org-chart-2026-12-18'), 'org-chart-2026-12-18'),
    ).not.toThrow();
  });
});
