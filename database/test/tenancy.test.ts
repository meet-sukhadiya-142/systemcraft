import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type DbHandle, roleOption } from '../src/client.js';
import { runMigrations } from '../src/migrator.js';
import { withSystem, withTenant } from '../src/tenant.js';
import { type TestDb, testDatabaseUrl, withTestDb } from '../src/testing.js';

// Module 06 §4 migration test: migration 0002 maps the per-project sharing model onto workspaces with
// nothing lost, then IAM-06 row-level security admits only the active workspace's rows (MTN-01, MTN-06).

const migrations = fileURLToPath(new URL('../migrations', import.meta.url));
/** SQLSTATE 42501: "new row violates row-level security policy". */
const RLS_VIOLATION = '42501';

/** A copy of the migrations folder that stops after `lastTag`. */
function migrationsUpTo(lastTag: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'sc-migrations-'));
  cpSync(migrations, dir, { recursive: true });
  const journalPath = join(dir, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { tag: string }[] };
  const end = journal.entries.findIndex((entry) => entry.tag === lastTag);
  journal.entries = journal.entries.slice(0, end + 1);
  writeFileSync(journalPath, JSON.stringify(journal));
  return dir;
}

const id = (prefix: string, body: string) => `${prefix}_${body.padEnd(16, 'a').slice(0, 16)}`;
const ADA = id('usr', 'ada');
const BOB = id('usr', 'bob');
const CAT = id('usr', 'cat');
const JUDGE = id('usr', 'judge');
const ADA_P1 = id('prj', 'adaone');
const ADA_P2 = id('prj', 'adatwo');
const CAT_P = id('prj', 'catone');
const JUDGE_P = id('prj', 'judgeone');
const LEGACY_TEAM = id('prj', 'legacyteam');
const LEGACY_JUDGE = id('prj', 'legacyjudge');
const SAMPLE = id('prj', 'samplerow');

async function seedSharingModel(client: pg.Client) {
  const user = (userId: string, email: string, first: string) =>
    client.query(
      `INSERT INTO users (id, email, first_name, last_name, password_hash) VALUES ($1, $2, $3, 'Test', 'x')`,
      [userId, email, first],
    );
  await user(ADA, 'ada@example.com', 'Ada');
  await user(BOB, 'bob@example.com', 'Bob');
  await user(CAT, 'cat@example.com', 'Cat');
  await user(JUDGE, 'judges@guest.systemcraft.invalid', 'Judges');
  const project = (projectId: string, scope: string) =>
    client.query(`INSERT INTO projects (id, access_scope, name) VALUES ($1, $2, $1)`, [
      projectId,
      scope,
    ]);
  for (const p of [ADA_P1, ADA_P2, CAT_P]) await project(p, 'team');
  await project(JUDGE_P, 'judge');
  await project(LEGACY_TEAM, 'team');
  await project(LEGACY_JUDGE, 'judge');
  await project(SAMPLE, 'sample');
  const member = (projectId: string, userId: string, role: string) =>
    client.query(`INSERT INTO project_members (project_id, user_id, role) VALUES ($1, $2, $3)`, [
      projectId,
      userId,
      role,
    ]);
  await member(ADA_P1, ADA, 'owner');
  await member(ADA_P2, ADA, 'owner');
  await member(CAT_P, CAT, 'owner');
  await member(JUDGE_P, JUDGE, 'owner');
  // Bob was shared both of Ada's projects with different roles, and Cat's as a viewer.
  await member(ADA_P1, BOB, 'viewer');
  await member(ADA_P2, BOB, 'editor');
  await member(CAT_P, BOB, 'viewer');
  await client.query(
    `INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, now() + interval '1 hour'), ($3, $4, now() + interval '1 hour')`,
    [id('ses', 'ada'), ADA, id('ses', 'judge'), JUDGE],
  );
}

describe.skipIf(!testDatabaseUrl())(
  'migration 0002: per-project sharing → workspaces (IAM-02)',
  () => {
    let testDb: TestDb;
    let admin: pg.Client;
    let app: DbHandle;
    const workspaceOf = new Map<string, string>();

    beforeAll(async () => {
      testDb = await withTestDb(undefined, { appRole: true });
      const partial = migrationsUpTo('0001_accounts');
      try {
        await runMigrations(testDb.url, partial, { role: testDb.role });
      } finally {
        rmSync(partial, { recursive: true, force: true });
      }
      admin = new pg.Client({ connectionString: testDb.url, options: roleOption(testDb.role) });
      await admin.connect();
      await seedSharingModel(admin);
      await runMigrations(testDb.url, migrations, { role: testDb.role });
      // As the owner role, FORCE row-level security applies: read the mapping in system mode.
      await admin.query(`SELECT set_config('app.system', 'on', false)`);
      const { rows } = await admin.query<{ user_id: string; workspace_id: string }>(
        `SELECT m.user_id, m.workspace_id FROM memberships m JOIN workspaces w ON w.id = m.workspace_id
        WHERE w.created_by = m.user_id OR w.kind = 'demo'`,
      );
      for (const row of rows) workspaceOf.set(row.user_id, row.workspace_id);
      app = createDb(testDb.url, { role: testDb.role, max: 2 });
    });
    afterAll(async () => {
      await app?.close();
      await admin?.end();
      await testDb?.drop();
    });

    it('gives every account its own workspace, and the judges account the demo workspace', async () => {
      const { rows } = await admin.query<{
        name: string;
        kind: string;
        role: string;
        user_id: string;
      }>(
        `SELECT w.name, w.kind, m.role, m.user_id FROM workspaces w JOIN memberships m ON m.workspace_id = w.id
        WHERE w.id = ANY($1) AND m.user_id = ANY($2) ORDER BY w.name`,
        [[...workspaceOf.values()], [ADA, BOB, CAT, JUDGE]],
      );
      expect(rows.filter((r) => workspaceOf.get(r.user_id) !== undefined)).toEqual(
        expect.arrayContaining([
          { name: "Ada's workspace", kind: 'standard', role: 'owner', user_id: ADA },
          { name: "Bob's workspace", kind: 'standard', role: 'owner', user_id: BOB },
          { name: 'Judges', kind: 'demo', role: 'editor', user_id: JUDGE },
        ]),
      );
      expect(workspaceOf.get(ADA)).toMatch(/^wsp_[a-z2-7]{16}$/);
    });

    it("moves each project into its owner's workspace and records the creator", async () => {
      const { rows } = await admin.query<{ id: string; workspace_id: string; created_by: string }>(
        `SELECT id, workspace_id, created_by FROM projects WHERE id = ANY($1) ORDER BY id`,
        [[ADA_P1, ADA_P2, CAT_P, JUDGE_P]],
      );
      expect(rows).toEqual(
        expect.arrayContaining([
          { id: ADA_P1, workspace_id: workspaceOf.get(ADA), created_by: ADA },
          { id: ADA_P2, workspace_id: workspaceOf.get(ADA), created_by: ADA },
          { id: CAT_P, workspace_id: workspaceOf.get(CAT), created_by: CAT },
          { id: JUDGE_P, workspace_id: workspaceOf.get(JUDGE), created_by: JUDGE },
        ]),
      );
    });

    it('keeps shared access as workspace membership with the highest project role', async () => {
      const { rows } = await admin.query<{ workspace_id: string; role: string }>(
        `SELECT workspace_id, role FROM memberships WHERE user_id = $1 ORDER BY role`,
        [BOB],
      );
      expect(rows).toEqual(
        expect.arrayContaining([
          { workspace_id: workspaceOf.get(ADA), role: 'editor' },
          { workspace_id: workspaceOf.get(CAT), role: 'viewer' },
          { workspace_id: workspaceOf.get(BOB), role: 'owner' },
        ]),
      );
    });

    it('places ownerless access-code projects by scope and turns samples into templates', async () => {
      const { rows } = await admin.query<{
        id: string;
        name: string | null;
        kind: string | null;
        is_template: boolean;
      }>(
        `SELECT p.id, w.name, w.kind, p.is_template FROM projects p LEFT JOIN workspaces w ON w.id = p.workspace_id
        WHERE p.id = ANY($1) ORDER BY p.id`,
        [[LEGACY_TEAM, LEGACY_JUDGE, SAMPLE]],
      );
      expect(rows).toEqual(
        expect.arrayContaining([
          { id: LEGACY_TEAM, name: 'Team', kind: 'standard', is_template: false },
          { id: LEGACY_JUDGE, name: 'Judges', kind: 'demo', is_template: false },
          { id: SAMPLE, name: null, kind: null, is_template: true },
        ]),
      );
    });

    it("points existing sessions at their account's workspace; the judges session is a guest", async () => {
      const { rows } = await admin.query<{ user_id: string; kind: string; workspace_id: string }>(
        `SELECT user_id, kind, workspace_id FROM sessions ORDER BY user_id`,
      );
      expect(rows).toEqual(
        expect.arrayContaining([
          { user_id: ADA, kind: 'user', workspace_id: workspaceOf.get(ADA) },
          { user_id: JUDGE, kind: 'guest', workspace_id: workspaceOf.get(JUDGE) },
        ]),
      );
    });

    it('drops the sharing table and the access scope (IAM-09)', async () => {
      const { rows } = await admin.query<{ t: string | null; c: number }>(
        `SELECT to_regclass('public.project_members')::text AS t,
              (SELECT count(*)::int FROM information_schema.columns
                WHERE table_name = 'projects' AND column_name = 'access_scope') AS c`,
      );
      expect(rows[0]).toEqual({ t: null, c: 0 });
    });

    it('MTN-06: with no context the policies return no workspace row (only the global templates)', async () => {
      const result = await app.db.execute<{ n: number; templates: number }>(
        sql`SELECT count(*) FILTER (WHERE NOT is_template)::int AS n, count(*) FILTER (WHERE is_template)::int AS templates
            FROM projects`,
      );
      expect(result.rows[0]).toEqual({ n: 0, templates: 1 });
      const sessions = await app.db.execute<{ n: number }>(
        sql`SELECT count(*)::int AS n FROM graph_versions`,
      );
      expect(sessions.rows[0]?.n).toBe(0);
    });

    it("T-25: under a workspace's context only its projects are visible, plus templates", async () => {
      const ids = await withTenant(app.db, workspaceOf.get(ADA)!, async (tx) =>
        (await tx.execute<{ id: string }>(sql`SELECT id FROM projects ORDER BY id`)).rows.map(
          (row) => row.id,
        ),
      );
      expect(ids.sort()).toEqual([ADA_P1, ADA_P2, SAMPLE].sort());
    });

    it("T-25: a write into another workspace's project is refused by the policy", async () => {
      await expect(
        withTenant(app.db, workspaceOf.get(ADA)!, (tx) =>
          tx.execute(sql`INSERT INTO graph_versions (id, project_id, doc, doc_hash, origin)
                       VALUES (${id('ver', 'intrusion')}, ${CAT_P}, '{}'::jsonb, 'x', 'user')`),
        ),
      ).rejects.toMatchObject({ cause: { code: RLS_VIOLATION } });
    });

    it('templates are read-only outside system mode', async () => {
      await expect(
        withTenant(app.db, workspaceOf.get(ADA)!, (tx) =>
          tx.execute(sql`INSERT INTO graph_versions (id, project_id, doc, doc_hash, origin)
                       VALUES (${id('ver', 'template')}, ${SAMPLE}, '{}'::jsonb, 'x', 'user')`),
        ),
      ).rejects.toMatchObject({ cause: { code: RLS_VIOLATION } });
    });

    it('system mode (dispatcher, sweeper, boot reclaim) sees every workspace', async () => {
      const n = await withSystem(
        app.db,
        async (tx) =>
          (await tx.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM projects`)).rows[0]
            ?.n,
      );
      expect(n).toBe(7);
    });
  },
);
