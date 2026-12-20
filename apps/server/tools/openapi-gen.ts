import { join } from 'node:path';
import { buildTestApp } from '../test/support/app.js';
import { REPOSITORY_ROOT, emit, jsonText, run } from './shared.js';

// `pnpm openapi:gen` writes docs/openapi.json from the Zod route schemas ([GD-3], REPO §11); `--check` fails when the
// committed copy drifts from the routes (CONTRACTS §10 check 2). Route registration never touches the bundles or the
// database, so the app is built with the labelled test doubles and nothing is dialled.

const OPENAPI_PATH = join(REPOSITORY_ROOT, 'docs', 'openapi.json');

async function openApiDocument(): Promise<unknown> {
  const { app } = await buildTestApp();
  try {
    await app.ready();
    return app.swagger();
  } finally {
    await app.close();
  }
}

run('openapi:gen', async () => emit(OPENAPI_PATH, jsonText(await openApiDocument())));
