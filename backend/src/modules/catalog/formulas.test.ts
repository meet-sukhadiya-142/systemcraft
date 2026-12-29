import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { defaultRawBundles, loadBundles } from '@systemcraft/catalog';
import type { ArchitectureDoc } from '@systemcraft/domain';
import b3 from '@systemcraft/domain/fixtures/api/architecture-doc.b3.json' with { type: 'json' };
import b4 from '@systemcraft/domain/fixtures/api/architecture-doc.b4.json' with { type: 'json' };
import b5 from '@systemcraft/domain/fixtures/api/architecture-doc.b5.json' with { type: 'json' };
import b6 from '@systemcraft/domain/fixtures/api/architecture-doc.b6.json' with { type: 'json' };
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import { evaluate } from '@systemcraft/engine';
import { describe, expect, it } from 'vitest';
import { paths } from '#core/config/paths.js';
import { REFERENCE_FORMULAS } from './formulas.js';

// ENG-02 (bug bash): every formula link in "Explain this number" opens /reference?q=<formulaId>, so every
// formula ID the engine emits must have a row in the reference list.

const loaded = loadBundles(defaultRawBundles());
if (!loaded.ok) throw new Error('bundles failed to load');
const listed = new Set(REFERENCE_FORMULAS.map((f) => f.formulaId));

const copy = (json: unknown) => JSON.parse(JSON.stringify(json)) as ArchitectureDoc;
const withPeak = (json: unknown) => {
  const doc = copy(json);
  doc.workload.peak = { multiplier: 2, durationSec: 3600, perMonth: 30 };
  return doc;
};

/** The formula IDs written as literals in the engine source: `formulaId: '…'` and derivation IDs. */
function sourceFormulaIds(): Set<string> {
  const dir = join(paths.backend, '..', 'core/engine/src');
  const ids = new Set<string>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
    const text = readFileSync(join(dir, file), 'utf8');
    for (const m of text.matchAll(/formulaId: ([^,\n]+)/g))
      for (const id of m[1]!.matchAll(/'([a-z]+\.[A-Za-z]+)'/g)) ids.add(id[1]!);
    for (const m of text.matchAll(/const \w*[fF]ormula\w* =([^;]+);/g))
      for (const id of m[1]!.matchAll(/'([a-z]+\.[A-Za-z]+)'/g)) ids.add(id[1]!);
    for (const m of text.matchAll(/derivations\.add\(\s*[^,]+,\s*([^\n]+)/g))
      for (const id of m[1]!.matchAll(/'([a-z]+\.[A-Za-z]+)'/g)) ids.add(id[1]!);
  }
  return ids;
}

describe('ENG-02 every engine formula ID resolves on /reference', () => {
  it('ENG-02: each derivation formulaId in the sample runs has a reference row', () => {
    const emitted = new Set<string>();
    for (const doc of [i1, b3, b4, b5, b6].flatMap((d) => [copy(d), withPeak(d)])) {
      const result = evaluate({ doc }, loaded.bundles);
      if (!result.valid) continue;
      for (const d of Object.values(result.derivations)) emitted.add(d.formulaId);
    }
    expect(emitted.size).toBeGreaterThan(10);
    expect([...emitted].filter((id) => !listed.has(id))).toEqual([]);
  });

  it('ENG-02: each formula ID written in the engine source has a reference row', () => {
    const ids = sourceFormulaIds();
    expect(ids.has('ceiling.beta')).toBe(true);
    expect([...ids].filter((id) => !listed.has(id))).toEqual([]);
  });

  it('every reference row names its formula once and cites an ARCHITECTURE section', () => {
    expect(listed.size).toBe(REFERENCE_FORMULAS.length);
    for (const f of REFERENCE_FORMULAS) expect(f.section).toMatch(/^A§\d/);
  });
});
