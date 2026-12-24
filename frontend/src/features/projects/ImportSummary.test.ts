import type { ArchitectureExport, Meta } from '@systemcraft/domain';
import meta from '@systemcraft/domain/fixtures/api/meta.preview.json';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json';
import { describe, expect, it } from 'vitest';
import { bundleMismatches } from './ImportSummary';

// EDT-10 import screen: a file naming bundles this server does not carry is reported before sending.

const server = meta as unknown as Meta;
const file = (versions: Partial<ArchitectureExport['versions']> = {}): ArchitectureExport =>
  ({
    mediaType: 'application/vnd.systemcraft.architecture+json',
    formatVersion: '1.0',
    exportedAt: '2026-12-24T10:00:00.000Z',
    doc: i1,
    inputOrigins: {},
    versions: { ...server.versions, ...versions },
    digests: server.digests,
    requirement: null,
    verification: null,
  }) as unknown as ArchitectureExport;

describe('bundleMismatches', () => {
  it("finds nothing when the file names this server's bundles", () => {
    expect(bundleMismatches(file(), server)).toEqual([]);
  });
  it('names each bundle the server does not carry', () => {
    expect(bundleMismatches(file({ pricingSnapshot: 'org-chart-2020-01-01' }), server)).toEqual([
      {
        key: 'pricingSnapshot',
        label: 'Pricing snapshot',
        file: 'org-chart-2020-01-01',
        server: server.versions.pricingSnapshot,
      },
    ]);
  });
  it('waits for /api/meta before judging', () => {
    expect(bundleMismatches(file({ engine: 'x' }), undefined)).toEqual([]);
  });
});
