import { describe, expect, it } from 'vitest';
import {
  ARCHITECTURE_EXPORT_MEDIA_TYPE,
  ArchitectureExport,
  type ArchitectureDoc,
  type InputOrigins,
} from '@systemcraft/domain';
import { loadEngine } from '../../src/core/compute/engine.js';
import { sampleDoc } from '../../src/modules/onboarding/samples.js';
import { repositoryBundles } from '../support/bundles.js';

// CONTRACTS §10 check 7 at fixture level (ROADMAP §2, real from Stage 4): the portable export of the I1 sample, made
// with the engine seam (module 01's labelled stand-in until module 03) and the repository bundles, survives a JSON round trip and the domain parse with the same hashes
// and origins. POST /api/import (EDT-09) then replaces the parse with the route.

const EXPORTED_AT = '2026-12-19T09:30:00.000Z';

async function exportOf(doc: ArchitectureDoc, inputOrigins: InputOrigins) {
  const engine = await loadEngine();
  const verified = await repositoryBundles();
  const result = engine.evaluate({ doc }, verified.bundles);
  if (!result.valid) {
    throw new Error(`${doc.name} does not evaluate`);
  }
  const { manifest } = verified;
  return ArchitectureExport.parse({
    mediaType: ARCHITECTURE_EXPORT_MEDIA_TYPE,
    formatVersion: '1.0',
    exportedAt: EXPORTED_AT,
    doc,
    inputOrigins,
    versions: {
      engine: manifest.engine,
      catalog: manifest.catalog,
      pricingSnapshot: manifest.pricingSnapshot,
      assumptions: manifest.assumptions,
      knowledge: manifest.knowledge,
    },
    digests: manifest.digests,
    requirement: null,
    verification: { inputHash: result.inputHash, resultHash: result.resultHash },
  });
}

/** What an import receives: the file's bytes, parsed with the domain schema. */
function transported(file: ArchitectureExport): ArchitectureExport {
  return ArchitectureExport.parse(JSON.parse(JSON.stringify(file)));
}

async function rehashed(file: ArchitectureExport) {
  const engine = await loadEngine();
  const { bundles } = await repositoryBundles();
  const result = engine.evaluate({ doc: file.doc }, bundles);
  return {
    inputHash: engine.canonicalise({ doc: file.doc }, bundles).inputHash,
    resultHash: result.valid ? result.resultHash : null,
  };
}

describe('Check 7 · export/import round trip (fixture-level until EDT-09)', () => {
  it('keeps the hashes and input origins of the I1 sample through a JSON round trip and the domain parse', async () => {
    const { bundles } = await repositoryBundles();
    const sample = sampleDoc('I1', 'I1 sample', bundles.pricing.snapshotId);
    const file = await exportOf(sample.doc, sample.inputOrigins);
    // A§8.12 and Appendix B.1 assume I1's payload and latency target; its other inputs come with the sample.
    expect(file.inputOrigins).toEqual({
      '/workload/rps': 'sample',
      '/workload/readShare': 'sample',
      '/workload/payloadKB': 'assumed',
      '/constraints/monthlyBudgetUsd': 'sample',
      '/constraints/maxLatencyMs': 'assumed',
      '/constraints/feasibilityMode': 'sample',
    });

    const imported = transported(file);

    expect(imported).toEqual(file);
    expect(await rehashed(imported)).toEqual(file.verification);
  });

  it('keeps an assumed and a user-confirmed equal value apart, under one engine hash', async () => {
    const { bundles } = await repositoryBundles();
    const sample = sampleDoc('I1', 'I1 sample', bundles.pricing.snapshotId);
    const assumed = await exportOf(sample.doc, sample.inputOrigins);
    // The user confirms the assumed 2 KB payload without changing it.
    const confirmed = await exportOf(sample.doc, {
      ...sample.inputOrigins,
      '/workload/payloadKB': 'user',
    });
    expect(confirmed.doc.workload.payloadKB).toBe(assumed.doc.workload.payloadKB);

    const [a, b] = [transported(assumed), transported(confirmed)];

    expect(a.inputOrigins['/workload/payloadKB']).toBe('assumed');
    expect(b.inputOrigins['/workload/payloadKB']).toBe('user');
    // Origins are not engine input (CONTRACTS §5.5), so both files verify to the same run.
    expect(b.verification).toEqual(a.verification);
  });

  it.todo(
    'POST /api/import of the export creates a version with identical inputHash and resultHash and both origins kept (needs EDT-09)',
  );
});
