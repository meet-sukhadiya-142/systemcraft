// @systemcraft/db: the only code that talks to PostgreSQL directly (REPO §1). Imported by backend and tools only.
export { createDb, createPool, type Db, type PoolOptions, type Tx } from './client.js';
export {
  DEFAULT_MIGRATIONS_SCHEMA,
  DEFAULT_SCHEMA,
  migrationLockKey,
  migrationStatus,
  runMigrations,
  type MigrationStatus,
  type MigratorOptions,
  type Queryable,
} from './migrator.js';
export { MIGRATIONS_FOLDER, migrate, pendingMigrations, type MigrateOptions } from './migrate.js';
export * as schema from './schema/index.js';
