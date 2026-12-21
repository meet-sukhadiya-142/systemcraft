import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// PLT-05 and PLT-FR-06 at process level: the real entry point (src/main.ts, through the same tsx loader as `pnpm dev`)
// validates the environment and the bundles before anything listens. `--check-config` exits 0 without listening; an
// unsafe environment exits 1 and names the broken rule, never a value.

const SERVER_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TSX = import.meta.resolve('tsx');
const KEY_VALUE = 'sk-must-never-be-printed-4c1d';

function start(env: Record<string, string>, args: string[] = ['--check-config']) {
  const result = spawnSync(process.execPath, ['--import', TSX, 'src/main.ts', ...args], {
    cwd: SERVER_ROOT,
    env: { PATH: process.env['PATH'] ?? '', ...env },
    encoding: 'utf8',
    timeout: 60_000,
  });
  return { code: result.status, output: `${result.stdout}${result.stderr}` };
}

const local = {
  APP_ENV: 'local',
  DATABASE_URL: 'postgres://systemcraft:unused@127.0.0.1:1/systemcraft',
  APP_ACCESS_CODE: 'local-access-code',
  SESSION_SECRET: randomBytes(32).toString('base64'),
  LLM_TRANSPORT: 'fixture',
  LOG_LEVEL: 'info',
};

describe('server startup (process level)', { timeout: 120_000 }, () => {
  it('--check-config verifies the environment and the bundle manifest, then exits 0 without listening', () => {
    const { code, output } = start(local);
    expect(code, output).toBe(0);
    expect(output).toContain('configuration and bundles verified');
    expect(output).toContain('"engine":"0.0.0-fixture"');
    expect(output).not.toContain('Server listening');
  });

  it('refuses a preview environment holding an AI key: exit 1, the rule named, the value never printed', () => {
    const { code, output } = start({
      ...local,
      APP_ENV: 'preview',
      APP_ACCESS_CODE: 'p'.repeat(24),
      LLM_API_KEY: KEY_VALUE,
    });
    expect(code).toBe(1);
    expect(output).toContain('configuration rejected');
    expect(output).toContain('LLM_API_KEY must be absent when APP_ENV=preview');
    expect(output).not.toContain(KEY_VALUE);
  });
});
