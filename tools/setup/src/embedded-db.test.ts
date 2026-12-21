import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ensureDatabase, SetupError } from './embedded-db.js';
import { REPO_ROOT } from './paths.js';

describe('PLT-13: which database a local command uses', () => {
  it('uses DATABASE_URL and starts no embedded database when it is set', async () => {
    const databaseUrl = 'postgres://systemcraft:unused@db.invalid:5432/systemcraft';
    const dataDir = '.toolchain/plt-13-never-created';
    const session = await ensureDatabase(
      { APP_ENV: 'local', DATABASE_URL: databaseUrl, EMBEDDED_PG_DIR: dataDir },
      { initialise: true },
    );
    expect(session).toMatchObject({ source: 'external', databaseUrl });
    await session.release();
    expect(existsSync(join(REPO_ROOT, dataDir))).toBe(false);
  });

  it('refuses the embedded database outside APP_ENV=local', async () => {
    await expect(
      ensureDatabase({ APP_ENV: 'preview' }, { initialise: true }),
    ).rejects.toBeInstanceOf(SetupError);
  });
});
