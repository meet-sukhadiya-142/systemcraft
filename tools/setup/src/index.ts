// @systemcraft/setup: the local developer tooling of PLT-13 (the embedded database, `pnpm dev`, `pnpm db:reset`).
// tools/setup/index.mjs is the plain-Node setup tool that runs before dependencies are installed.
export {
  DEFAULT_DIR,
  DEFAULT_PORT,
  embeddedConfig,
  embeddedDatabaseUrl,
  ensureDatabase,
  isInitialised,
  isRunning,
  portIsFree,
  SetupError,
  type DatabaseSession,
  type EmbeddedConfig,
} from './embedded-db.js';
export { localEnv, readEnvFile } from './env-file.js';
export { ENV_FILE, REPO_ROOT } from './paths.js';
