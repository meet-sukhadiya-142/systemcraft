import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { afterAll, describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const eslint = new ESLint({ cwd: repoRoot });

async function ruleIds(filePath: string, code: string): Promise<(string | null)[]> {
  const [result] = await eslint.lintText(code, { filePath: join(repoRoot, filePath) });
  return (result?.messages ?? []).map((message) => message.ruleId);
}

describe('E4-D1-01 deterministic-package lint rules', () => {
  it('Math.random() in packages/engine fails lint', async () => {
    const ids = await ruleIds('packages/engine/src/x.ts', 'export const r = Math.random();\n');
    expect(ids).toContain('no-restricted-properties');
  });

  it('the ** operator in packages/engine fails lint', async () => {
    const ids = await ruleIds('packages/engine/src/x.ts', 'export const r = 2 ** 3;\n');
    expect(ids).toContain('no-restricted-syntax');
  });

  it('new Date() in packages/domain fails lint', async () => {
    const ids = await ruleIds('packages/domain/src/x.ts', 'export const d = new Date();\n');
    expect(ids).toContain('no-restricted-syntax');
  });

  it('fetch in packages/catalog fails lint', async () => {
    const ids = await ruleIds('packages/catalog/src/x.ts', "export const p = fetch('/x');\n");
    expect(ids).toContain('no-restricted-globals');
  });

  it('node:fs in packages/knowledge fails lint', async () => {
    const ids = await ruleIds('packages/knowledge/src/x.ts', "import 'node:fs';\n");
    expect(ids).toContain('no-restricted-imports');
  });

  it('Math.random() in packages/llm (not deterministic) passes the restriction', async () => {
    const ids = await ruleIds('packages/llm/src/x.ts', 'export const r = Math.random();\n');
    expect(ids).not.toContain('no-restricted-properties');
  });
});

describe('E4-D1-01 layer rules', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'systemcraft-layers-'));
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));

  // Runs the real `lint:layers` configuration against a scratch tree.
  function violations(files: Record<string, string>): string[] {
    const dir = mkdtempSync(join(scratch, 'case-'));
    copyFileSync(join(repoRoot, 'tsconfig.base.json'), join(dir, 'tsconfig.base.json'));
    for (const [name, source] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), source);
    }
    const run = spawnSync(
      process.execPath,
      [
        join(repoRoot, 'node_modules/dependency-cruiser/bin/dependency-cruiser.mjs'),
        'packages',
        '--config',
        join(repoRoot, '.dependency-cruiser.cjs'),
        '--output-type',
        'json',
      ],
      { cwd: dir, encoding: 'utf8' },
    );
    if (!run.stdout) {
      throw new Error(`dependency-cruiser did not run: ${run.error?.message ?? run.stderr}`);
    }
    const result = JSON.parse(run.stdout) as {
      summary: { violations: { rule: { name: string } }[] };
    };
    return result.summary.violations.map((violation) => violation.rule.name);
  }

  it('importing openai in packages/engine fails lint:layers', () => {
    const names = violations({ 'packages/engine/src/index.ts': "import 'openai';\n" });
    expect(names).toContain('deterministic-no-io-libs');
  });

  it('engine importing knowledge fails lint:layers', () => {
    const names = violations({
      'packages/engine/src/index.ts': "import '../../knowledge/src/index.ts';\n",
      'packages/knowledge/src/index.ts': 'export const k = 1;\n',
    });
    expect(names).toContain('engine-layer');
  });

  it('engine importing domain passes lint:layers', () => {
    const names = violations({
      'packages/engine/src/index.ts': "import '../../domain/src/index.ts';\n",
      'packages/domain/src/index.ts': 'export const d = 1;\n',
    });
    expect(names).toEqual([]);
  });

  it('importing openai outside packages/llm fails lint:layers (A§4.4 rule 3)', () => {
    const names = violations({ 'packages/ai/src/index.ts': "import 'openai';\n" });
    expect(names).toContain('llm-only-gateway');
  });

  it('importing openai in packages/llm passes the gateway rule', () => {
    const names = violations({ 'packages/llm/src/index.ts': "import 'openai';\n" });
    expect(names).not.toContain('llm-only-gateway');
  });
});
