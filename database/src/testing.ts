import { randomBytes } from 'node:crypto';
import pg from 'pg';

/**
 * PostgreSQL for tests: `TEST_DATABASE_URL`, else `DATABASE_URL` (set by `pnpm test` through
 * tools/setup/with-db.mjs, or by CI). Undefined when neither is set, so database suites can skip.
 */
export const testDatabaseUrl = (): string | undefined =>
  process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || undefined;

const withDatabaseName = (url: string, name: string): string => {
  const parsed = new URL(url);
  parsed.pathname = `/${name}`;
  return parsed.toString();
};

export interface TestDb {
  url: string;
  /** Set with `appRole`: run migrations and the app as this role (`createDb(url, { role })`). */
  role?: string;
  drop: () => Promise<void>;
}

/**
 * A NOLOGIN, non-superuser role without BYPASSRLS. A test database created for it is owned by it, like the
 * VM's database is owned by the app role, so row-level security applies exactly as in production (FORCE).
 */
export const TEST_APP_ROLE = 'systemcraft_test_app';

/**
 * Creates an empty database for one test file and returns its URL; `drop()` removes it. A database
 * rather than a schema, because Drizzle's generated foreign keys name the `public` schema.
 * Needs a role with CREATEDB (the embedded PostgreSQL user and the CI service user have it).
 */
export async function withTestDb(
  baseUrl = testDatabaseUrl(),
  options: { appRole?: boolean } = {},
): Promise<TestDb> {
  if (!baseUrl) throw new Error('No TEST_DATABASE_URL or DATABASE_URL for database tests.');
  const name = `sc_test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: baseUrl });
  await admin.connect();
  try {
    if (options.appRole) {
      // Shared by every test database on the server; concurrent test files may race to create it.
      await admin.query(`DO $$ BEGIN
          CREATE ROLE ${TEST_APP_ROLE} NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
        EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
        END $$`);
    }
    await admin.query(`CREATE DATABASE ${name}${options.appRole ? ` OWNER ${TEST_APP_ROLE}` : ''}`);
  } catch (error) {
    throw new Error(
      `Cannot create a test database (${(error as Error).message}). Set TEST_DATABASE_URL to a role with CREATEDB.`,
      { cause: error },
    );
  } finally {
    await admin.end();
  }
  return {
    url: withDatabaseName(baseUrl, name),
    ...(options.appRole ? { role: TEST_APP_ROLE } : {}),
    drop: async () => {
      const client = new pg.Client({ connectionString: baseUrl });
      await client.connect();
      try {
        await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      } finally {
        await client.end();
      }
    },
  };
}
