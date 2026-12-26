import {
  type ArchitectureDoc,
  architectureExportSchema,
  type Meta,
  type VersionDetail,
} from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { buildExport, copyName, parseImport } from './exportFile';

const meta = {
  versions: {
    engine: '0.10.0',
    catalog: 'cat',
    pricingSnapshot: 'snap',
    assumptions: 'asm',
    knowledge: 'stub',
    prompts: 'stub',
  },
  digests: { catalog: 'abc' },
} as unknown as Meta;

const version = {
  doc: i1 as ArchitectureDoc,
  inputOrigins: { '/workload/payloadKB': 'assumed' },
  inputHash: 'in',
  resultHash: 'out',
} as unknown as VersionDetail;

describe('EDT-10 export files', () => {
  it('builds an envelope that parses back, without the prompts version', () => {
    const file = buildExport(version, meta, new Date('2026-12-24T00:00:00Z'));
    expect(architectureExportSchema.parse(file).versions).not.toHaveProperty('prompts');
    expect(parseImport(JSON.stringify(file))).toEqual({ ok: true, file });
  });

  it('rejects non-JSON, foreign JSON and a malformed export with a reason', () => {
    expect(parseImport('{')).toMatchObject({ ok: false, reason: 'The file is not valid JSON.' });
    expect(parseImport('{"nodes":[]}')).toMatchObject({
      ok: false,
      reason: 'This is not a SystemCraft architecture export.',
    });
    const bad = { ...buildExport(version, meta), formatVersion: '2.0' };
    expect(parseImport(JSON.stringify(bad))).toMatchObject({ ok: false });
  });

  it('keeps suggested names within 60 characters', () => {
    expect(copyName('Checkout', '(copy)')).toBe('Checkout (copy)');
    expect([...copyName('x'.repeat(60), '(imported)')]).toHaveLength(60);
  });
});
