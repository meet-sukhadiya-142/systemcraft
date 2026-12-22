import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readEnv } from './config/env.js';
import { verifyBundles } from './config/bundles.js';
import { paths } from './config/paths.js';
import { buildApp } from './http/app.js';
import { createLifecycle } from './lifecycle/shutdown.js';

// `pnpm openapi:gen`: writes the OpenAPI document from the route schemas. Needs no database.
const target = resolve(process.argv[2] ?? `${paths.backend}/../docs/openapi.json`);
const env = readEnv({
  APP_ENV: 'local',
  DATABASE_URL: 'postgres://openapi@127.0.0.1:1/openapi',
  APP_ACCESS_CODE: 'openapi-generator',
  SESSION_SECRET: Buffer.alloc(32).toString('base64'),
});
const app = await buildApp({
  env,
  db: null,
  bundles: verifyBundles(paths.bundlesManifest),
  lifecycle: createLifecycle({ graceMs: 1000, log: () => app.log }),
  compute: null,
  logger: false,
});
await app.ready();
writeFileSync(target, `${JSON.stringify(app.swagger(), null, 2)}\n`);
await app.close();
process.stdout.write(`wrote ${target}\n`);
