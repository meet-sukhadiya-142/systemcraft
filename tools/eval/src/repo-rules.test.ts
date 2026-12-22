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
  it('Math.random() in core/engine fails lint', async () => {
    const ids = await ruleIds('core/engine/src/x.ts', 'export const r = Math.random();\n');
    expect(ids).toContain('no-restricted-properties');
  });

  it('the ** operator in core/engine fails lint', async () => {
    const ids = await ruleIds('core/engine/src/x.ts', 'export const r = 2 ** 3;\n');
    expect(ids).toContain('no-restricted-syntax');
  });

  it('new Date() in core/domain fails lint', async () => {
    const ids = await ruleIds('core/domain/src/x.ts', 'export const d = new Date();\n');
    expect(ids).toContain('no-restricted-syntax');
  });

  it('fetch in core/catalog fails lint', async () => {
    const ids = await ruleIds('core/catalog/src/x.ts', "export const p = fetch('/x');\n");
    expect(ids).toContain('no-restricted-globals');
  });

  it('node:fs in core/knowledge fails lint', async () => {
    const ids = await ruleIds('core/knowledge/src/x.ts', "import 'node:fs';\n");
    expect(ids).toContain('no-restricted-imports');
  });

  it('Math.random() in ai/llm (not deterministic) passes the restriction', async () => {
    const ids = await ruleIds('ai/llm/src/x.ts', 'export const r = Math.random();\n');
    expect(ids).not.toContain('no-restricted-properties');
  });
});

const scratch = mkdtempSync(join(tmpdir(), 'systemcraft-layers-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

// Runs the real `lint:layers` configuration against a scratch tree.
function violations(files: Record<string, string>): string[] {
  const dir = mkdtempSync(join(scratch, 'case-'));
  for (const config of ['tsconfig.base.json', 'frontend/tsconfig.json']) {
    mkdirSync(dirname(join(dir, config)), { recursive: true });
    copyFileSync(join(repoRoot, config), join(dir, config));
  }
  // The frontend tsconfig (it holds the @/* alias) needs at least one input file.
  mkdirSync(join(dir, 'frontend/src'));
  writeFileSync(join(dir, 'frontend/src/index.ts'), 'export {};\n');
  for (const [name, source] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), source);
  }
  const run = spawnSync(
    process.execPath,
    [
      join(repoRoot, 'node_modules/dependency-cruiser/bin/dependency-cruiser.mjs'),
      ...new Set(Object.keys(files).map((name) => name.split('/')[0] ?? name)),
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

describe('E4-D1-01 layer rules', () => {
  it('importing openai in core/engine fails lint:layers', () => {
    const names = violations({ 'core/engine/src/index.ts': "import 'openai';\n" });
    expect(names).toContain('deterministic-no-io-libs');
  });

  it('engine importing knowledge fails lint:layers', () => {
    const names = violations({
      'core/engine/src/index.ts': "import '../../knowledge/src/index.ts';\n",
      'core/knowledge/src/index.ts': 'export const k = 1;\n',
    });
    expect(names).toContain('engine-layer');
  });

  it('engine importing domain passes lint:layers', () => {
    const names = violations({
      'core/engine/src/index.ts': "import '../../domain/src/index.ts';\n",
      'core/domain/src/index.ts': 'export const d = 1;\n',
    });
    expect(names).toEqual([]);
  });

  it('importing openai outside ai/llm fails lint:layers (A§4.4 rule 3)', () => {
    const names = violations({ 'ai/pipelines/src/index.ts': "import 'openai';\n" });
    expect(names).toContain('llm-only-gateway');
  });

  it('importing openai in ai/llm passes the gateway rule', () => {
    const names = violations({ 'ai/llm/src/index.ts': "import 'openai';\n" });
    expect(names).not.toContain('llm-only-gateway');
  });
});

describe('layer-first layout boundaries', () => {
  const db = { 'database/src/index.ts': 'export const db = 1;\n' };

  it('frontend importing database fails lint:layers', () => {
    const names = violations({
      ...db,
      'frontend/src/x.ts': "import '../../database/src/index.ts';\n",
    });
    expect(names).toContain('database-only-backend');
  });

  it('backend importing database passes lint:layers', () => {
    const names = violations({
      ...db,
      'backend/src/x.ts': "import '../../database/src/index.ts';\n",
    });
    expect(names).toEqual([]);
  });

  it('a backend module importing a file inside another module fails lint:layers', () => {
    const names = violations({
      'backend/src/modules/jobs/run.ts': "import '../scenarios/basis.ts';\n",
      'backend/src/modules/scenarios/basis.ts': 'export const b = 1;\n',
    });
    expect(names).toContain('module-boundaries');
  });

  it("a backend module importing another module's index.ts passes lint:layers", () => {
    const names = violations({
      'backend/src/modules/jobs/run.ts': "import '../scenarios/index.ts';\n",
      'backend/src/modules/scenarios/index.ts': 'export const s = 1;\n',
    });
    expect(names).toEqual([]);
  });

  it('a frontend feature importing a file inside another feature fails lint:layers', () => {
    const names = violations({
      'frontend/src/features/results/Dock.tsx': "import '../editor/canvas/Canvas.tsx';\n",
      'frontend/src/features/editor/canvas/Canvas.tsx': 'export const c = 1;\n',
    });
    expect(names).toContain('module-boundaries');
  });

  it('the backend kernel or the shared frontend code importing a module fails lint:layers', () => {
    const names = violations({
      'backend/src/core/http/app.ts': "import '../../modules/jobs/index.ts';\n",
      'backend/src/modules/jobs/index.ts': 'export const j = 1;\n',
      'frontend/src/shared/store/doc.ts': "import '../../features/editor/index.ts';\n",
      'frontend/src/features/editor/index.ts': 'export const e = 1;\n',
    });
    expect(names).toEqual(expect.arrayContaining(['kernel-not-modules', 'shared-not-features']));
  });
});
