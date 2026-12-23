import pg from 'pg';

export * from './client.js';
export * from './migrator.js';
export * from './tenant.js';
export * as schema from './schema/index.js';

export const VERSION = '0.0.0';

/** True when PostgreSQL at `url` accepts a connection and answers a query within `timeoutMs`. */
export async function pingDatabase(url: string, timeoutMs = 2000): Promise<boolean> {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: timeoutMs });
  try {
    await client.connect();
    await client.query('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}
