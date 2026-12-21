import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_FOLDER } from '../src/migrate.js';
import { runMigrations } from '../src/migrator.js';
import { schemaShape, section9Ddl } from './support/schema-shape.js';
import { describeDb, testSchemaName, withClient } from './support/test-db.js';

// Contract check 13 (CONTRACTS §10, errata 2026-12-19): the §9 DDL, extracted from CONTRACTS.md, runs on an empty
// PostgreSQL 16 database and creates every table and foreign key, including jobs_proposal_fk after both jobs and
// proposals exist; the Drizzle migrations create the same tables, columns, constraints and indexes.

const CONTRACTS_MD = new URL('../../docs/implementation/CONTRACTS.md', import.meta.url);
// A new table raises TABLE_COUNT in the same pull request as its migration (modules/README §4.3).
const TABLE_COUNT = 20;
const ddl = section9Ddl(readFileSync(CONTRACTS_MD, 'utf8'));

describe('CONTRACTS §9 DDL extraction', () => {
  it('finds all 20 tables and adds jobs_proposal_fk only after jobs and proposals exist', () => {
    const tables = [...ddl.matchAll(/^CREATE TABLE (\w+)/gm)].map((match) => match[1]);
    expect(tables).toHaveLength(TABLE_COUNT);
    const alter = ddl.search(/^ALTER TABLE jobs ADD CONSTRAINT jobs_proposal_fk /m);
    expect(alter).toBeGreaterThan(ddl.search(/^CREATE TABLE jobs \(/m));
    expect(alter).toBeGreaterThan(ddl.search(/^CREATE TABLE proposals \(/m));
  });
});

describeDb('contract check 13: §9 DDL and the Drizzle migrations', () => {
  const contractSchema = testSchemaName('contract');
  const migratedSchema = testSchemaName('migrated');

  afterAll(async () => {
    await withClient(async (client) => {
      await client.query(`DROP SCHEMA IF EXISTS "${contractSchema}" CASCADE`);
      await client.query(`DROP SCHEMA IF EXISTS "${migratedSchema}" CASCADE`);
    });
  });

  it('runs the §9 DDL on PostgreSQL 16 and creates every table and foreign key', async () => {
    await withClient(async (client) => {
      const version = await client.query<{ server_version_num: string }>('SHOW server_version_num');
      expect(Math.floor(Number(version.rows[0]?.server_version_num) / 10_000)).toBe(16);

      await client.query(`CREATE SCHEMA "${contractSchema}"`);
      await client.query('BEGIN');
      await client.query(`SET LOCAL search_path TO "${contractSchema}"`);
      await client.query(ddl);
      await client.query('COMMIT');

      const shape = await schemaShape(client, contractSchema);
      expect(shape.tables).toHaveLength(TABLE_COUNT);
      expect(shape.foreignKeyNames).toContain('jobs_proposal_fk');
    });
  });

  it('matches the tables, columns, constraints and indexes the Drizzle migrations create', async () => {
    await withClient(async (client) => {
      await runMigrations(client, { migrationsFolder: MIGRATIONS_FOLDER, schema: migratedSchema });
      const contract = await schemaShape(client, contractSchema);
      const migrated = await schemaShape(client, migratedSchema);
      expect(migrated.tables).toEqual(contract.tables);
      expect(migrated.columns).toEqual(contract.columns);
      expect(migrated.constraints).toEqual(contract.constraints);
      expect(migrated.indexes).toEqual(contract.indexes);
      expect(migrated.foreignKeyNames).toContain('jobs_proposal_fk');
    });
  });
});
