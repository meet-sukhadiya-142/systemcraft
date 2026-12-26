import { schema } from '@systemcraft/db';
import { testDatabaseUrl } from '@systemcraft/db/testing';
import {
  createJobResponseSchema,
  createProjectResponseSchema,
  deleteWorkspaceResponseSchema,
  errorEnvelopeSchema,
  type Me,
  type Pipeline,
  workspaceSchema,
} from '@systemcraft/domain';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dbTestApp, signUp } from '#core/testing.js';

// ADM-04 (D-51) against a real PostgreSQL with row-level security: only an owner deletes a workspace, after
// typing its name; the sign-up (default) workspace cannot be deleted; the workspace disappears for every member
// at once, its sessions move elsewhere, its links, keys and jobs stop, and no other workspace changes.

const { auditEvents, jobs, providerCredentials, workspaces } = schema;

/** A pipeline that never runs here (no runner): it lets AI jobs be admitted and stay queued. */
const idle: Pipeline = async function* () {
  yield { type: 'progress', data: { done: 0, total: 1, unit: 'steps' } };
  return { status: 'succeeded', result: null };
};

describe.skipIf(!testDatabaseUrl())('ADM-04 delete a workspace (D-51)', () => {
  let t: Awaited<ReturnType<typeof dbTestApp>>;
  let app: FastifyInstance;
  let owner: { cookie: string; me: Me };
  let editor: { cookie: string; me: Me };
  let admin: { cookie: string; me: Me };
  let team: string;
  let teamProject: string;
  let ownProject: string;
  let pendingInvite: string;
  let queuedJob: string;

  const call = (
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    cookie: string,
    payload?: unknown,
  ) => app.inject({ method, url, payload: payload as never, headers: { cookie } });
  const errorOf = (body: string) => errorEnvelopeSchema.parse(JSON.parse(body));
  const meOf = async (cookie: string) => (await call('GET', '/api/me', cookie)).json<Me>();
  const tokenOf = async (role: 'editor' | 'admin') => {
    const response = await call('POST', `/api/workspaces/${team}/invitations`, owner.cookie, {
      role,
    });
    expect(response.statusCode).toBe(201);
    return (response.json() as { url: string }).url.split('/invite/')[1]!;
  };
  const project = async (cookie: string, name: string) => {
    const response = await call('POST', '/api/projects', cookie, { name, sample: 'I1' });
    expect(response.statusCode).toBe(201);
    return createProjectResponseSchema.parse(response.json()).project.projectId;
  };

  beforeAll(async () => {
    t = await dbTestApp({ jobs: { runner: false, pipelines: { advise: idle } } });
    app = t.app;
    owner = await signUp(app);
    ownProject = await project(owner.cookie, 'In the default workspace');

    // A second workspace with an editor and an admin who joined through invitations (so the editor has no
    // workspace of their own), a project, a key, a queued AI job and a pending invitation link.
    const created = await call('POST', '/api/workspaces', owner.cookie, { name: 'Team Alpha' });
    expect(created.statusCode).toBe(201);
    team = workspaceSchema.parse(created.json()).workspaceId;
    expect(
      (await call('PUT', '/api/me/active-workspace', owner.cookie, { workspaceId: team }))
        .statusCode,
    ).toBe(200);
    editor = await signUp(app, { invitationToken: await tokenOf('editor') });
    admin = await signUp(app, { invitationToken: await tokenOf('admin') });
    pendingInvite = await tokenOf('editor');
    teamProject = await project(owner.cookie, 'Team design');
    const saved = await call(
      'PUT',
      `/api/workspaces/${team}/ai-provider/keys/openai`,
      owner.cookie,
      {
        apiKey: 'sk-test-delete-workspace-0123456789',
        test: false,
      },
    );
    expect(saved.statusCode).toBe(200);
    const job = await call('POST', '/api/jobs', editor.cookie, {
      kind: 'advise',
      projectId: teamProject,
      idempotencyKey: 'before-delete-1',
      input: { kind: 'advise', question: 'How does it scale?' },
    });
    expect(job.statusCode).toBe(202);
    queuedJob = createJobResponseSchema.parse(job.json()).jobId;
  }, 60_000);
  afterAll(async () => t?.close());

  it('the sign-up workspace is the default one and nobody can delete it', async () => {
    const me = await meOf(owner.cookie);
    const own = me.workspaces.find((w) => w.workspaceId !== team)!;
    expect(own.isDefault).toBe(true);
    expect(me.workspaces.find((w) => w.workspaceId === team)?.isDefault).toBe(false);
    const refused = await call('DELETE', `/api/workspaces/${own.workspaceId}`, owner.cookie, {
      confirmName: own.name,
    });
    expect(refused.statusCode).toBe(409);
    expect(errorOf(refused.body).code).toBe('E_DEFAULT_WORKSPACE');
  });

  it('only an owner may delete: an admin and an editor get 403', async () => {
    for (const member of [admin, editor]) {
      const refused = await call('DELETE', `/api/workspaces/${team}`, member.cookie, {
        confirmName: 'Team Alpha',
      });
      expect(refused.statusCode).toBe(403);
      expect(errorOf(refused.body)).toMatchObject({
        code: 'E_FORBIDDEN_ROLE',
        message: expect.stringContaining('Only an owner'),
      });
    }
  });

  it('a name that does not match is refused and nothing changes', async () => {
    const refused = await call('DELETE', `/api/workspaces/${team}`, owner.cookie, {
      confirmName: 'Team alpha',
    });
    expect(refused.statusCode).toBe(422);
    expect(errorOf(refused.body).details).toEqual([{ field: '/confirmName' }]);
    const [row] = await t.asSystem((tx) =>
      tx.select().from(workspaces).where(eq(workspaces.id, team)),
    );
    expect(row!.status).toBe('active');
    expect((await call('GET', `/api/projects/${teamProject}`, editor.cookie)).statusCode).toBe(200);
  });

  it('the owner deletes it: it is hidden for every member at once and its projects can no longer be opened', async () => {
    const deleted = await call('DELETE', `/api/workspaces/${team}`, owner.cookie, {
      confirmName: 'Team Alpha',
    });
    expect(deleted.statusCode).toBe(202);
    const body = deleteWorkspaceResponseSchema.parse(deleted.json());
    const days = (Date.parse(body.purgeAfter) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThan(30.1);

    for (const member of [owner, editor, admin]) {
      const me = await meOf(member.cookie);
      expect(me.workspaces.map((w) => w.workspaceId)).not.toContain(team);
      expect(me.activeWorkspace.workspaceId).not.toBe(team);
      expect((await call('GET', `/api/projects/${teamProject}`, member.cookie)).statusCode).toBe(
        404,
      );
      expect((await call('GET', `/api/workspaces/${team}/members`, member.cookie)).statusCode).toBe(
        404,
      );
      expect(
        (await call('PUT', '/api/me/active-workspace', member.cookie, { workspaceId: team }))
          .statusCode,
      ).toBe(404);
    }
    // The owner is back in their default workspace, signed in; the editor, who had no other workspace, got a
    // new default one of their own.
    expect((await meOf(owner.cookie)).activeWorkspace.isDefault).toBe(true);
    const editorMe = await meOf(editor.cookie);
    expect(editorMe.workspaces).toHaveLength(1);
    expect(editorMe.activeWorkspace).toMatchObject({ role: 'owner', isDefault: true });
  });

  it('its invitation links stop working, its AI keys are destroyed and its queued job is cancelled', async () => {
    expect(
      (await app.inject({ method: 'GET', url: `/api/invitations/${pendingInvite}` })).statusCode,
    ).toBe(404);
    const keys = await t.asSystem((tx) =>
      tx.select().from(providerCredentials).where(eq(providerCredentials.workspaceId, team)),
    );
    expect(keys).toEqual([]);
    let status = '';
    for (let i = 0; i < 50 && status !== 'cancelled'; i++) {
      const [row] = await t.asSystem((tx) => tx.select().from(jobs).where(eq(jobs.id, queuedJob)));
      status = row!.status;
      if (status !== 'cancelled') await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(status).toBe('cancelled');
  });

  it('is recorded in the audit trail, keeps its data for the purge, and leaves every other workspace unchanged', async () => {
    const [row] = await t.asSystem((tx) =>
      tx.select().from(workspaces).where(eq(workspaces.id, team)),
    );
    expect(row).toMatchObject({ status: 'deleting', statusReason: 'deleted by an owner' });
    expect(row!.purgeAfter).not.toBeNull();
    const events = await t.asSystem((tx) =>
      tx.select().from(auditEvents).where(eq(auditEvents.workspaceId, team)),
    );
    expect(events.find((e) => e.action === 'workspace.deleted')).toMatchObject({
      actorUserId: owner.me.user.userId,
      details: { name: 'Team Alpha' },
    });
    expect((await call('GET', `/api/projects/${ownProject}`, owner.cookie)).statusCode).toBe(200);
    const again = await call('DELETE', `/api/workspaces/${team}`, owner.cookie, {
      confirmName: 'Team Alpha',
    });
    expect(again.statusCode).toBe(404);
  });
});
