import { schema } from '@systemcraft/db';
import { testDatabaseUrl } from '@systemcraft/db/testing';
import {
  acceptInvitationResponseSchema,
  createInvitationResponseSchema,
  createProjectResponseSchema,
  errorEnvelopeSchema,
  invitationPreviewSchema,
  listAuditResponseSchema,
  listInvitationsResponseSchema,
  listProjectsResponseSchema,
  listSessionsResponseSchema,
  listWorkspaceMembersResponseSchema,
  listWorkspacesResponseSchema,
  meSchema,
  metaSchema,
  workspaceSchema,
} from '@systemcraft/domain';
import i1 from '@systemcraft/domain/fixtures/api/architecture-doc.i1.json' with { type: 'json' };
import { eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dbTestApp, signUp, TEST_ACCESS_CODE, TEST_PASSWORD, testEnv } from '#core/testing.js';
import { JUDGE_EMAIL } from './sessions.js';

// Module 06 (CONTRACTS §5.1): accounts and sessions (IAM-03), workspaces and roles (IAM-04), invitations
// (IAM-05), per-user limits (IAM-08), the audit list and session list (IAM-09) and the judges' path.

const code = (response: LightMyRequestResponse) => errorEnvelopeSchema.parse(response.json()).code;
const status = (response: LightMyRequestResponse) =>
  response.statusCode < 400 ? response.statusCode : [response.statusCode, code(response)];
const cookieOf = (response: LightMyRequestResponse) =>
  `sc_session=${response.cookies.find((c) => c.name === 'sc_session')!.value}`;
const tokenOf = (url: string) => url.split('/invite/')[1]!;

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
const call = (
  app: FastifyInstance,
  cookie: string,
  method: Method,
  url: string,
  payload?: unknown,
  ip = '127.0.0.1',
) => app.inject({ method, url, payload: payload as never, headers: { cookie }, remoteAddress: ip });

describe.skipIf(!testDatabaseUrl())('module 06: accounts, workspaces and access', () => {
  let t: Awaited<ReturnType<typeof dbTestApp>>;
  beforeAll(async () => {
    t = await dbTestApp();
  });
  afterAll(async () => t?.close());

  const as = (cookie: string, method: Method, url: string, payload?: unknown, ip?: string) =>
    call(t.app, cookie, method, url, payload, ip);
  const login = (email: string, password: string, ip: string, cookie = '') =>
    as(cookie, 'POST', '/api/auth/login', { email, password }, ip);
  const me = async (cookie: string) => meSchema.parse((await as(cookie, 'GET', '/api/me')).json());
  const newProject = async (cookie: string, name = 'Project') => {
    const response = await as(cookie, 'POST', '/api/projects', { name, sample: 'I1' });
    expect(response.statusCode).toBe(201);
    return createProjectResponseSchema.parse(response.json());
  };
  const invite = async (cookie: string, workspaceId: string, body: object) => {
    const response = await as(cookie, 'POST', `/api/workspaces/${workspaceId}/invitations`, body);
    expect(response.statusCode).toBe(201);
    return createInvitationResponseSchema.parse(response.json());
  };
  /** A second account that joined `owner`'s workspace through an invitation with `role`. */
  const joined = async (
    owner: { cookie: string; me: { activeWorkspace: { workspaceId: string } } },
    role: string,
  ) => {
    const { url } = await invite(owner.cookie, owner.me.activeWorkspace.workspaceId, { role });
    const member = await signUp(t.app);
    const accepted = await as(member.cookie, 'POST', `/api/invitations/${tokenOf(url)}/accept`);
    expect(accepted.statusCode).toBe(200);
    return member;
  };

  describe('IAM-03 accounts and sessions', () => {
    it('AUTH-01: sign-up creates "<first name>\'s workspace" with the caller as owner, in one submit', async () => {
      const response = await t.app.inject({
        method: 'POST',
        url: '/api/auth/signup',
        payload: {
          firstName: '  Ada ',
          lastName: 'Lovelace',
          email: '  Ada.Lovelace@Example.COM ',
          password: TEST_PASSWORD,
        },
      });
      expect(response.statusCode).toBe(201);
      const created = meSchema.parse(response.json());
      expect(created.user).toMatchObject({ email: 'ada.lovelace@example.com', firstName: 'Ada' });
      expect(created.session.kind).toBe('user');
      expect(created.activeWorkspace).toMatchObject({
        name: "Ada's workspace",
        kind: 'standard',
        role: 'owner',
      });
      expect(created.workspaces).toEqual([created.activeWorkspace]);
      const cookie = response.cookies.find((c) => c.name === 'sc_session')!;
      expect(cookie).toMatchObject({
        httpOnly: true,
        sameSite: 'Strict',
        path: '/',
        maxAge: 43200,
      });
      const [row] = await t.asSystem((tx) =>
        tx.select().from(schema.users).where(eq(schema.users.id, created.user.userId)),
      );
      expect(row!.passwordHash).toMatch(/^scrypt\$15\$8\$3\$/);
      expect(row!.passwordHash).not.toContain(TEST_PASSWORD);
    });

    it('refuses a taken email whatever its case, and weak passwords', async () => {
      await signUp(t.app, { email: 'taken@example.com' });
      const attempt = (email: string, password: string, firstName = 'A') =>
        t.app.inject({
          method: 'POST',
          url: '/api/auth/signup',
          payload: { firstName, lastName: 'B', email, password },
        });
      expect(status(await attempt('TAKEN@example.com', TEST_PASSWORD))).toEqual([
        409,
        'E_EMAIL_TAKEN',
      ]);
      expect(status(await attempt('short@example.com', 'too-short'))).toEqual([
        422,
        'E_WEAK_PASSWORD',
      ]);
      expect(status(await attempt('same@example.com', 'Same@Example.com'))).toEqual([
        422,
        'E_WEAK_PASSWORD',
      ]);
      expect(status(await attempt('blank@example.com', TEST_PASSWORD, '   '))).toEqual([
        422,
        'E_VALIDATION',
      ]);
    });

    it('AUTH-04: a wrong password and an unknown email answer alike, and the failure is audited without the email', async () => {
      const { email } = await signUp(t.app);
      const wrong = await login(email, 'not-the-password', '10.0.0.1');
      const unknown = await login('nobody@example.com', TEST_PASSWORD, '10.0.0.1');
      expect(status(wrong)).toEqual([401, 'E_INVALID_CREDENTIALS']);
      expect(unknown.json()).toEqual(wrong.json());
      const rows = await t.asSystem((tx) =>
        tx
          .select()
          .from(schema.auditEvents)
          .where(eq(schema.auditEvents.action, 'auth.login_failed')),
      );
      expect(rows.length).toBeGreaterThanOrEqual(2);
      expect(JSON.stringify(rows)).not.toContain('nobody@example.com');
    });

    it('AUTH-03: signs in with any email case, rotates the session and signs out for real', async () => {
      const { email, cookie: first } = await signUp(t.app);
      const response = await login(email.toUpperCase(), TEST_PASSWORD, '10.0.0.2', first);
      expect(response.statusCode).toBe(200);
      const second = cookieOf(response);
      expect(status(await as(first, 'GET', '/api/me'))).toEqual([401, 'E_UNAUTHENTICATED']);
      expect((await as(second, 'GET', '/api/me')).statusCode).toBe(200);
      const logout = await as(second, 'POST', '/api/auth/logout');
      expect(logout.statusCode).toBe(204);
      expect(status(await as(second, 'GET', '/api/me'))).toEqual([401, 'E_UNAUTHENTICATED']);
    });

    it('AUTH-06: an expired session gets 401', async () => {
      const { cookie, me: created } = await signUp(t.app);
      await t.asSystem((tx) =>
        tx
          .update(schema.sessions)
          .set({ expiresAt: new Date(Date.now() - 1000) })
          .where(eq(schema.sessions.userId, created.user.userId)),
      );
      expect(status(await as(cookie, 'GET', '/api/projects'))).toEqual([401, 'E_UNAUTHENTICATED']);
    });

    it('AUTH-05: blocks the sixth failure per email with 429 and Retry-After, even from new addresses', async () => {
      const { email } = await signUp(t.app);
      for (let i = 0; i < 5; i++) {
        expect(code(await login(email, 'wrong-password', `10.1.0.${i}`))).toBe(
          'E_INVALID_CREDENTIALS',
        );
      }
      const blocked = await login(email, TEST_PASSWORD, '10.1.0.99');
      expect(status(blocked)).toEqual([429, 'E_RATE_LIMITED']);
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    });

    it('records tour progress', async () => {
      const { cookie } = await signUp(t.app);
      const response = await as(cookie, 'PATCH', '/api/me/onboarding', {
        tour: 'home',
        status: 'completed',
      });
      expect(meSchema.parse(response.json()).onboarding.tours).toEqual({
        home: 'completed',
        editor: 'not_started',
      });
    });
  });

  describe('IAM-04 workspaces, memberships and roles', () => {
    it('creates another workspace with just a name and switches to it; the project list follows', async () => {
      const ada = await signUp(t.app);
      const mine = await newProject(ada.cookie, 'In my own workspace');
      const created = await as(ada.cookie, 'POST', '/api/workspaces', { name: 'Platform team' });
      expect(created.statusCode).toBe(201);
      const team = workspaceSchema.parse(created.json());
      const list = listWorkspacesResponseSchema.parse(
        (await as(ada.cookie, 'GET', '/api/workspaces')).json(),
      );
      expect(list.workspaces.map((w) => [w.name, w.role])).toEqual([
        [ada.me.activeWorkspace.name, 'owner'],
        ['Platform team', 'owner'],
      ]);
      const switched = await as(ada.cookie, 'PUT', '/api/me/active-workspace', {
        workspaceId: team.workspaceId,
      });
      expect(meSchema.parse(switched.json()).activeWorkspace.workspaceId).toBe(team.workspaceId);
      const projects = listProjectsResponseSchema.parse(
        (await as(ada.cookie, 'GET', '/api/projects')).json(),
      );
      expect(projects.projects).toEqual([]);
      // IAM-FR-17: the other workspace's project answers 404 naming the workspace to switch to.
      const elsewhere = await as(ada.cookie, 'GET', `/api/projects/${mine.project.projectId}`);
      expect(status(elsewhere)).toEqual([404, 'E_NOT_FOUND']);
      expect(errorEnvelopeSchema.parse(elsewhere.json()).details[0]).toMatchObject({
        workspaceId: ada.me.activeWorkspace.workspaceId,
        workspaceName: ada.me.activeWorkspace.name,
      });
    });

    it('refuses to switch to a workspace the caller does not belong to', async () => {
      const ada = await signUp(t.app);
      const bob = await signUp(t.app);
      const response = await as(ada.cookie, 'PUT', '/api/me/active-workspace', {
        workspaceId: bob.me.activeWorkspace.workspaceId,
      });
      expect(status(response)).toEqual([404, 'E_NOT_FOUND']);
    });

    it('AUTH-15: a viewer reads but gets 403 E_FORBIDDEN_ROLE on every write and run', async () => {
      const owner = await signUp(t.app);
      const { project, version } = await newProject(owner.cookie);
      const viewer = await joined(owner, 'viewer');
      const projectId = project.projectId;
      expect((await as(viewer.cookie, 'GET', `/api/projects/${projectId}`)).statusCode).toBe(200);
      expect(
        (await as(viewer.cookie, 'GET', `/api/projects/${projectId}/versions`)).statusCode,
      ).toBe(200);
      expect((await as(viewer.cookie, 'GET', `/api/engine/runs/${version.runId}`)).statusCode).toBe(
        200,
      );
      const writes: [Method, string, unknown][] = [
        ['PATCH', `/api/projects/${projectId}`, { name: 'Nope' }],
        [
          'POST',
          `/api/projects/${projectId}/versions`,
          { parentId: version.versionId, clientRev: 1, doc: i1, inputOrigins: {} },
        ],
        [
          'PUT',
          `/api/projects/${projectId}/head`,
          { versionId: version.versionId, expectedHeadVersionId: version.versionId },
        ],
        ['POST', '/api/engine/runs', { projectId, versionId: version.versionId }],
        ['POST', '/api/projects', { name: 'Nope', sample: null }],
      ];
      for (const [method, url, payload] of writes) {
        expect([method, url, status(await as(viewer.cookie, method, url, payload))]).toEqual([
          method,
          url,
          [403, 'E_FORBIDDEN_ROLE'],
        ]);
      }
    });

    it('never grants above the granter, keeps admins off owners and always keeps an owner', async () => {
      const owner = await signUp(t.app);
      const workspaceId = owner.me.activeWorkspace.workspaceId;
      const admin = await joined(owner, 'admin');
      const editor = await joined(owner, 'editor');
      const members = `/api/workspaces/${workspaceId}/members`;
      expect(
        status(
          await as(admin.cookie, 'PATCH', `${members}/${editor.me.user.userId}`, { role: 'owner' }),
        ),
      ).toEqual([403, 'E_FORBIDDEN_ROLE']);
      expect(
        status(
          await as(admin.cookie, 'PATCH', `${members}/${owner.me.user.userId}`, { role: 'editor' }),
        ),
      ).toEqual([403, 'E_FORBIDDEN_ROLE']);
      expect(
        status(await as(admin.cookie, 'DELETE', `${members}/${owner.me.user.userId}`)),
      ).toEqual([403, 'E_FORBIDDEN_ROLE']);
      expect(
        status(
          await as(editor.cookie, 'PATCH', `${members}/${admin.me.user.userId}`, {
            role: 'viewer',
          }),
        ),
      ).toEqual([403, 'E_FORBIDDEN_ROLE']);
      expect(
        status(
          await as(owner.cookie, 'PATCH', `${members}/${owner.me.user.userId}`, { role: 'admin' }),
        ),
      ).toEqual([409, 'E_LAST_OWNER']);
      expect(
        status(await as(owner.cookie, 'DELETE', `${members}/${owner.me.user.userId}`)),
      ).toEqual([409, 'E_LAST_OWNER']);
      const promoted = await as(admin.cookie, 'PATCH', `${members}/${editor.me.user.userId}`, {
        role: 'admin',
      });
      expect(promoted.statusCode).toBe(200);
      const list = listWorkspaceMembersResponseSchema.parse(promoted.json());
      expect(list.members.map((m) => m.role)).toEqual(['owner', 'admin', 'admin']);
    });

    it('MTN-08: a removed member is signed out of that workspace at once', async () => {
      const owner = await signUp(t.app);
      const { project } = await newProject(owner.cookie);
      const member = await joined(owner, 'editor');
      const workspaceId = owner.me.activeWorkspace.workspaceId;
      expect(
        (await as(member.cookie, 'GET', `/api/projects/${project.projectId}`)).statusCode,
      ).toBe(200);
      const removed = await as(
        owner.cookie,
        'DELETE',
        `/api/workspaces/${workspaceId}/members/${member.me.user.userId}`,
      );
      expect(removed.statusCode).toBe(204);
      expect(status(await as(member.cookie, 'GET', `/api/projects/${project.projectId}`))).toEqual([
        401,
        'E_UNAUTHENTICATED',
      ]);
      const back = await login(member.email, TEST_PASSWORD, '10.2.0.1');
      const again = cookieOf(back);
      expect(meSchema.parse(back.json()).activeWorkspace.workspaceId).toBe(
        member.me.workspaces[0]!.workspaceId,
      );
      expect(status(await as(again, 'GET', `/api/projects/${project.projectId}`))).toEqual([
        404,
        'E_NOT_FOUND',
      ]);
    });

    it('lets owners and admins rename the workspace, and not editors', async () => {
      const owner = await signUp(t.app);
      const workspaceId = owner.me.activeWorkspace.workspaceId;
      const editor = await joined(owner, 'editor');
      expect(
        status(await as(editor.cookie, 'PATCH', `/api/workspaces/${workspaceId}`, { name: 'X' })),
      ).toEqual([403, 'E_FORBIDDEN_ROLE']);
      const renamed = await as(owner.cookie, 'PATCH', `/api/workspaces/${workspaceId}`, {
        name: '  Checkout team ',
      });
      expect(workspaceSchema.parse(renamed.json()).name).toBe('Checkout team');
    });
  });

  describe('IAM-05 invitations', () => {
    it('AUTH-02: a teammate signs up through the link without an access code and lands in the workspace and project', async () => {
      const owner = await signUp(t.app);
      const { project } = await newProject(owner.cookie, 'Shared checkout');
      const workspaceId = owner.me.activeWorkspace.workspaceId;
      const { url, invitation } = await invite(owner.cookie, workspaceId, {
        role: 'editor',
        projectId: project.projectId,
      });
      expect(invitation).toMatchObject({
        status: 'pending',
        role: 'editor',
        projectId: project.projectId,
      });
      const preview = invitationPreviewSchema.parse(
        (await t.app.inject({ url: `/api/invitations/${tokenOf(url)}` })).json(),
      );
      expect(preview).toMatchObject({
        workspaceName: owner.me.activeWorkspace.name,
        role: 'editor',
        projectName: 'Shared checkout',
        projectId: project.projectId,
      });
      const signed = await signUp(t.app, { invitationToken: tokenOf(url) });
      expect(signed.me.activeWorkspace).toMatchObject({ workspaceId, role: 'editor' });
      expect(signed.me.workspaces).toHaveLength(1);
      expect(
        (await as(signed.cookie, 'GET', `/api/projects/${project.projectId}`)).statusCode,
      ).toBe(200);
      // Single use: a second person cannot use the same link.
      const again = await t.app.inject({ url: `/api/invitations/${tokenOf(url)}` });
      expect(status(again)).toEqual([404, 'E_INVITE_INVALID']);
    });

    it('accepting as an existing account switches to that workspace; accepting twice is idempotent', async () => {
      const owner = await signUp(t.app);
      const bob = await signUp(t.app);
      const workspaceId = owner.me.activeWorkspace.workspaceId;
      const { url } = await invite(owner.cookie, workspaceId, { role: 'viewer' });
      const first = await as(bob.cookie, 'POST', `/api/invitations/${tokenOf(url)}/accept`);
      expect(acceptInvitationResponseSchema.parse(first.json())).toEqual({
        workspaceId,
        projectId: null,
      });
      expect((await me(bob.cookie)).activeWorkspace).toMatchObject({ workspaceId, role: 'viewer' });
      expect(
        (await as(bob.cookie, 'POST', `/api/invitations/${tokenOf(url)}/accept`)).statusCode,
      ).toBe(200);
      const list = listInvitationsResponseSchema.parse(
        (await as(owner.cookie, 'GET', `/api/workspaces/${workspaceId}/invitations`)).json(),
      );
      expect(list.invitations[0]).toMatchObject({ status: 'accepted' });
    });

    it('answers 404 E_INVITE_INVALID for unknown, revoked and expired links', async () => {
      const owner = await signUp(t.app);
      const workspaceId = owner.me.activeWorkspace.workspaceId;
      const unknown = await t.app.inject({
        url: `/api/invitations/${'A'.repeat(43)}`,
        remoteAddress: '10.3.0.1',
      });
      expect(status(unknown)).toEqual([404, 'E_INVITE_INVALID']);
      const revokedLink = await invite(owner.cookie, workspaceId, { role: 'editor' });
      const revoke = await as(
        owner.cookie,
        'DELETE',
        `/api/workspaces/${workspaceId}/invitations/${revokedLink.invitation.invitationId}`,
      );
      expect(revoke.statusCode).toBe(204);
      expect(
        status(
          await t.app.inject({
            url: `/api/invitations/${tokenOf(revokedLink.url)}`,
            remoteAddress: '10.3.0.2',
          }),
        ),
      ).toEqual([404, 'E_INVITE_INVALID']);
      const expired = await invite(owner.cookie, workspaceId, { role: 'editor', expiresInDays: 1 });
      await t.asSystem((tx) =>
        tx
          .update(schema.invitations)
          .set({ expiresAt: new Date(Date.now() - 1000) })
          .where(eq(schema.invitations.id, expired.invitation.invitationId)),
      );
      const bob = await signUp(t.app);
      expect(
        status(await as(bob.cookie, 'POST', `/api/invitations/${tokenOf(expired.url)}/accept`)),
      ).toEqual([404, 'E_INVITE_INVALID']);
    });

    it('lets only owners and admins invite, never above their own role, and only into their own projects', async () => {
      const owner = await signUp(t.app);
      const workspaceId = owner.me.activeWorkspace.workspaceId;
      const editor = await joined(owner, 'editor');
      const admin = await joined(owner, 'admin');
      const url = `/api/workspaces/${workspaceId}/invitations`;
      expect(status(await as(editor.cookie, 'POST', url, { role: 'viewer' }))).toEqual([
        403,
        'E_FORBIDDEN_ROLE',
      ]);
      expect(status(await as(admin.cookie, 'POST', url, { role: 'owner' }))).toEqual([
        403,
        'E_FORBIDDEN_ROLE',
      ]);
      const stranger = await signUp(t.app);
      const theirs = await newProject(stranger.cookie);
      expect(
        status(
          await as(owner.cookie, 'POST', url, {
            role: 'viewer',
            projectId: theirs.project.projectId,
          }),
        ),
      ).toEqual([404, 'E_NOT_FOUND']);
      expect(
        status(await as(owner.cookie, 'POST', url, { role: 'viewer', expiresInDays: 8 })),
      ).toEqual([422, 'E_VALIDATION']);
    });

    it('keeps an email-locked invitation for that address only', async () => {
      const owner = await signUp(t.app);
      const { url } = await invite(owner.cookie, owner.me.activeWorkspace.workspaceId, {
        role: 'editor',
        email: 'grace@example.com',
      });
      const other = await signUp(t.app);
      expect(
        status(await as(other.cookie, 'POST', `/api/invitations/${tokenOf(url)}/accept`)),
      ).toEqual([404, 'E_INVITE_INVALID']);
      const grace = await signUp(t.app, {
        email: 'grace@example.com',
        invitationToken: tokenOf(url),
      });
      expect(grace.me.activeWorkspace.workspaceId).toBe(owner.me.activeWorkspace.workspaceId);
    });
  });

  describe('bug bash fixes (accounts)', () => {
    it('ACC-01: an existing member keeps their role, and the link stays usable and unaudited', async () => {
      const owner = await signUp(t.app);
      const workspaceId = owner.me.activeWorkspace.workspaceId;
      const member = await joined(owner, 'viewer');
      const { url } = await invite(owner.cookie, workspaceId, { role: 'admin' });
      const preview = invitationPreviewSchema.parse(
        (await as('', 'GET', `/api/invitations/${tokenOf(url)}`)).json(),
      );
      expect(preview.workspaceId).toBe(workspaceId);
      const accepted = await as(member.cookie, 'POST', `/api/invitations/${tokenOf(url)}/accept`);
      expect(accepted.statusCode).toBe(200);
      expect((await me(member.cookie)).activeWorkspace).toMatchObject({
        workspaceId,
        role: 'viewer',
      });
      const list = listInvitationsResponseSchema.parse(
        (await as(owner.cookie, 'GET', `/api/workspaces/${workspaceId}/invitations`)).json(),
      );
      expect(list.invitations.find((i) => i.role === 'admin')).toMatchObject({
        status: 'pending',
      });
      const events = listAuditResponseSchema.parse(
        (await as(owner.cookie, 'GET', `/api/workspaces/${workspaceId}/audit`)).json(),
      ).events;
      expect(
        events.filter((e) => e.action === 'invitation.accepted' && e.details.role === 'admin'),
      ).toEqual([]);
      // The link still works for the person it was meant for.
      const newcomer = await signUp(t.app);
      await as(newcomer.cookie, 'POST', `/api/invitations/${tokenOf(url)}/accept`);
      expect((await me(newcomer.cookie)).activeWorkspace).toMatchObject({
        workspaceId,
        role: 'admin',
      });
    });

    it('ACC-02: leaving a workspace keeps you signed in, in another of your workspaces', async () => {
      const owner = await signUp(t.app);
      const member = await joined(owner, 'editor');
      const teamId = owner.me.activeWorkspace.workspaceId;
      const ownId = member.me.workspaces[0]!.workspaceId;
      expect((await me(member.cookie)).activeWorkspace.workspaceId).toBe(teamId);
      const left = await as(
        member.cookie,
        'DELETE',
        `/api/workspaces/${teamId}/members/${member.me.user.userId}`,
      );
      expect(left.statusCode).toBe(204);
      const after = await me(member.cookie);
      expect(after.activeWorkspace.workspaceId).toBe(ownId);
      expect(after.workspaces.map((w) => w.workspaceId)).not.toContain(teamId);
    });

    it('ACC-04: accepting a link whose project was deleted opens the workspace, not the project', async () => {
      const owner = await signUp(t.app);
      const workspaceId = owner.me.activeWorkspace.workspaceId;
      const { project } = await newProject(owner.cookie);
      const { url } = await invite(owner.cookie, workspaceId, {
        role: 'viewer',
        projectId: project.projectId,
      });
      expect(
        (await as(owner.cookie, 'DELETE', `/api/projects/${project.projectId}`)).statusCode,
      ).toBeLessThan(300);
      const bob = await signUp(t.app);
      const accepted = await as(bob.cookie, 'POST', `/api/invitations/${tokenOf(url)}/accept`);
      expect(acceptInvitationResponseSchema.parse(accepted.json())).toEqual({
        workspaceId,
        projectId: null,
      });
    });

    it('ACC-04: a live project is still returned on accept', async () => {
      const owner = await signUp(t.app);
      const workspaceId = owner.me.activeWorkspace.workspaceId;
      const { project } = await newProject(owner.cookie);
      const { url } = await invite(owner.cookie, workspaceId, {
        role: 'viewer',
        projectId: project.projectId,
      });
      const bob = await signUp(t.app);
      const accepted = await as(bob.cookie, 'POST', `/api/invitations/${tokenOf(url)}/accept`);
      expect(acceptInvitationResponseSchema.parse(accepted.json()).projectId).toBe(
        project.projectId,
      );
    });

    it('ACC-09: role errors use "an editor"', async () => {
      const owner = await signUp(t.app);
      const editor = await joined(owner, 'editor');
      const workspaceId = owner.me.activeWorkspace.workspaceId;
      const response = await as(editor.cookie, 'GET', `/api/workspaces/${workspaceId}/audit`);
      expect(errorEnvelopeSchema.parse(response.json()).message).toBe(
        'Only an owner or admin can do this; you are an editor.',
      );
    });

    it('ACC-11: the email with a leading or trailing space is refused as a password', async () => {
      for (const [email, password] of [
        ['pad-a@example.com', ' pad-a@example.com'],
        ['pad-b@example.com', 'PAD-B@example.com  '],
      ] as const) {
        const response = await t.app.inject({
          method: 'POST',
          url: '/api/auth/signup',
          payload: { firstName: 'A', lastName: 'B', email, password },
        });
        expect(status(response)).toEqual([422, 'E_WEAK_PASSWORD']);
      }
    });

    it('ACC-12: names and workspace names of only zero-width characters are refused', async () => {
      const response = await t.app.inject({
        method: 'POST',
        url: '/api/auth/signup',
        payload: {
          firstName: '\u200b\u200b',
          lastName: '\u200b',
          email: 'zw@example.com',
          password: TEST_PASSWORD,
        },
      });
      expect(status(response)).toEqual([422, 'E_VALIDATION']);
      const owner = await signUp(t.app);
      const created = await as(owner.cookie, 'POST', '/api/workspaces', { name: '\u200b\u200d' });
      expect(status(created)).toEqual([422, 'E_VALIDATION']);
    });

    it('EDT-01: a label with an unpaired surrogate saves without it instead of failing', async () => {
      const owner = await signUp(t.app);
      const response = await as(owner.cookie, 'POST', '/api/projects', {
        name: `${'a'.repeat(59)}\ud83d`,
        sample: 'I1',
      });
      expect(response.statusCode).toBe(201);
      expect(createProjectResponseSchema.parse(response.json()).project.name).toBe('a'.repeat(59));
    });
  });

  describe('IAM-09 audit and sessions', () => {
    it('shows owners and admins the audit list; members get 403', async () => {
      const owner = await signUp(t.app);
      const workspaceId = owner.me.activeWorkspace.workspaceId;
      const editor = await joined(owner, 'editor');
      await as(
        owner.cookie,
        'PATCH',
        `/api/workspaces/${workspaceId}/members/${editor.me.user.userId}`,
        { role: 'viewer' },
      );
      const audit = listAuditResponseSchema.parse(
        (await as(owner.cookie, 'GET', `/api/workspaces/${workspaceId}/audit`)).json(),
      );
      expect(audit.events.map((e) => e.action)).toEqual(
        expect.arrayContaining([
          'member.role_changed',
          'invitation.accepted',
          'invitation.created',
        ]),
      );
      expect(audit.events[0]).toMatchObject({
        action: 'member.role_changed',
        details: { from: 'editor', to: 'viewer' },
      });
      const viewer = await login(editor.email, TEST_PASSWORD, '10.4.0.1');
      expect(
        status(await as(cookieOf(viewer), 'GET', `/api/workspaces/${workspaceId}/audit`)),
      ).toEqual([403, 'E_FORBIDDEN_ROLE']);
    });

    it("lists the caller's sessions and revokes another one at once", async () => {
      const { cookie, email } = await signUp(t.app);
      const laptop = cookieOf(await login(email, TEST_PASSWORD, '10.5.0.1'));
      const list = listSessionsResponseSchema.parse(
        (await as(cookie, 'GET', '/api/me/sessions')).json(),
      );
      expect(list.sessions.filter((s) => s.current)).toHaveLength(1);
      const other = list.sessions.find((s) => !s.current)!;
      expect((await as(cookie, 'DELETE', `/api/me/sessions/${other.sessionId}`)).statusCode).toBe(
        204,
      );
      expect(status(await as(laptop, 'GET', '/api/me'))).toEqual([401, 'E_UNAUTHENTICATED']);
      expect((await as(cookie, 'GET', '/api/me')).statusCode).toBe(200);
    });
  });
});

describe.skipIf(!testDatabaseUrl())('IAM-08 per-user API limit', () => {
  let t: Awaited<ReturnType<typeof dbTestApp>>;
  beforeAll(async () => {
    t = await dbTestApp({ env: testEnv({ RATE_LIMIT_API_PER_MIN: '60' }) });
  });
  afterAll(async () => t?.close());

  it("one user's traffic never throttles another user", async () => {
    const busy = await signUp(t.app);
    const quiet = await signUp(t.app);
    for (let i = 0; i < 60; i++) await call(t.app, busy.cookie, 'GET', '/api/me');
    expect(status(await call(t.app, busy.cookie, 'GET', '/api/me'))).toEqual([
      429,
      'E_RATE_LIMITED',
    ]);
    expect((await call(t.app, quiet.cookie, 'GET', '/api/me')).statusCode).toBe(200);
  });
});

describe.skipIf(!testDatabaseUrl())('D-46 open sign-up on preview and crest', () => {
  for (const appEnv of ['preview', 'crest'] as const) {
    it(`${appEnv}: email and password only, no access code`, async () => {
      // crest is built like the judge-access tests below: its live LLM settings do not matter here.
      const env =
        appEnv === 'crest'
          ? { ...testEnv(), appEnv, judgeAccessCode: 'judge-access-code-24-chars' }
          : testEnv({ APP_ENV: appEnv, APP_ACCESS_CODE: 'team-access-code-24-chars' });
      const t = await dbTestApp({ env });
      try {
        const meta = metaSchema.parse((await t.app.inject('/api/meta')).json());
        expect(meta.signup).toEqual({ accessCodeRequired: false, invitationRequired: false });
        const created = await t.app.inject({
          method: 'POST',
          url: '/api/auth/signup',
          payload: {
            firstName: 'O',
            lastName: 'P',
            email: `open-${appEnv}@example.com`,
            password: TEST_PASSWORD,
          },
        });
        expect(created.statusCode).toBe(201);
        expect(created.cookies.find((c) => c.name === 'sc_session')).toBeDefined();
      } finally {
        await t.close();
      }
    });
  }
});

describe.skipIf(!testDatabaseUrl())(
  'IAM-FR-04 sign-up gate on preview, set by an administrator',
  () => {
    const ACCESS = 'preview-team-access-code-24';
    let t: Awaited<ReturnType<typeof dbTestApp>>;
    beforeAll(async () => {
      t = await dbTestApp({ env: testEnv({ APP_ENV: 'preview', APP_ACCESS_CODE: ACCESS }) });
      await t.asSystem((tx) =>
        tx.insert(schema.platformSettings).values({ key: 'auth.signup', value: 'invite_or_code' }),
      );
    });
    afterAll(async () => t?.close());

    const signup = (extra: object, email: string, headers = {}) =>
      t.app.inject({
        method: 'POST',
        url: '/api/auth/signup',
        headers,
        payload: { firstName: 'P', lastName: 'Q', email, password: TEST_PASSWORD, ...extra },
      });

    it('reports the gate in /api/meta and needs the team code or an invitation', async () => {
      const meta = metaSchema.parse((await t.app.inject('/api/meta')).json());
      expect(meta.signup).toEqual({ accessCodeRequired: true, invitationRequired: false });
      expect(status(await signup({}, 'gate1@example.com'))).toEqual([401, 'E_ACCESS_DENIED']);
      expect(
        status(await signup({ accessCode: 'wrong-code-but-long-enough' }, 'gate2@example.com')),
      ).toEqual([401, 'E_ACCESS_DENIED']);
      const owner = await signup({ accessCode: ACCESS }, 'gate3@example.com');
      expect(owner.statusCode).toBe(201);
      const workspaceId = meSchema.parse(owner.json()).activeWorkspace.workspaceId;
      const created = await call(
        t.app,
        cookieOf(owner),
        'POST',
        `/api/workspaces/${workspaceId}/invitations`,
        {
          role: 'editor',
        },
      );
      const { url } = createInvitationResponseSchema.parse(created.json());
      const invited = await signup({ invitationToken: tokenOf(url) }, 'gate4@example.com');
      expect(invited.statusCode).toBe(201);
    });

    it('marks the cookie Secure only over HTTPS, so the plain-HTTP VM preview still signs in', async () => {
      const http = await signup({ accessCode: ACCESS }, 'http@example.com');
      const plain = http.cookies.find((c) => c.name === 'sc_session')!;
      expect(plain.secure).toBeUndefined();
      const https = await signup({ accessCode: ACCESS }, 'https@example.com', {
        'x-forwarded-proto': 'https',
      });
      expect(https.cookies.find((c) => c.name === 'sc_session')!.secure).toBe(true);
    });
  },
);

describe.skipIf(!testDatabaseUrl())('IAM-FR-13 judge access', () => {
  const JUDGE = 'judge-access-code-for-the-demo-24';
  const session = (app: FastifyInstance, accessCode: string, ip = '10.9.0.1') =>
    app.inject({ method: 'POST', url: '/api/session', payload: { accessCode }, remoteAddress: ip });

  describe('on crest', () => {
    let t: Awaited<ReturnType<typeof dbTestApp>>;
    beforeAll(async () => {
      t = await dbTestApp({ env: { ...testEnv(), appEnv: 'crest', judgeAccessCode: JUDGE } });
    });
    afterAll(async () => t?.close());

    it('opens a guest session in the Judges workspace, shared by every judge', async () => {
      expect(metaSchema.parse((await t.app.inject('/api/meta')).json()).judgeAccess).toBe(true);
      const first = await session(t.app, JUDGE);
      expect(first.statusCode).toBe(200);
      const judge = meSchema.parse(first.json());
      expect(judge.user).toMatchObject({ firstName: 'Judges', email: JUDGE_EMAIL });
      expect(judge.session.kind).toBe('guest');
      expect(judge.activeWorkspace).toMatchObject({ name: 'Judges', kind: 'demo', role: 'editor' });
      const cookieA = cookieOf(first);
      const created = await call(t.app, cookieA, 'POST', '/api/projects', {
        name: 'Judge demo',
        sample: 'I1',
      });
      const project = createProjectResponseSchema.parse(created.json()).project;
      expect(project.workspaceId).toBe(judge.activeWorkspace.workspaceId);
      const cookieB = cookieOf(await session(t.app, JUDGE, '10.9.0.2'));
      const list = listProjectsResponseSchema.parse(
        (await call(t.app, cookieB, 'GET', '/api/projects')).json(),
      );
      expect(list.projects.map((p) => p.projectId)).toContain(project.projectId);
      // A guest cannot create workspaces, and sees only its own session of the shared account.
      expect(
        status(await call(t.app, cookieA, 'POST', '/api/workspaces', { name: 'Mine' })),
      ).toEqual([403, 'E_FORBIDDEN_ROLE']);
      const sessions = listSessionsResponseSchema.parse(
        (await call(t.app, cookieA, 'GET', '/api/me/sessions')).json(),
      );
      expect(sessions.sessions).toHaveLength(1);
    });

    it('refuses a wrong code, rate-limits guessing and never signs in with a password', async () => {
      expect(status(await session(t.app, 'not-the-judge-code', '10.9.1.1'))).toEqual([
        401,
        'E_ACCESS_DENIED',
      ]);
      const password = await t.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: JUDGE_EMAIL, password: 'guest$judge' },
      });
      expect(status(password)).toEqual([401, 'E_INVALID_CREDENTIALS']);
      for (let i = 0; i < 5; i += 1) await session(t.app, `wrong-code-${i}-long`, '10.9.2.2');
      expect(status(await session(t.app, JUDGE, '10.9.2.2'))).toEqual([429, 'E_RATE_LIMITED']);
    });

    it('reserves the guest address at sign-up', async () => {
      const response = await t.app.inject({
        method: 'POST',
        url: '/api/auth/signup',
        payload: {
          firstName: 'A',
          lastName: 'B',
          email: JUDGE_EMAIL,
          password: TEST_PASSWORD,
          accessCode: TEST_ACCESS_CODE,
        },
      });
      expect(status(response)).toEqual([409, 'E_EMAIL_TAKEN']);
    });
  });

  it('is closed outside crest, even with the right code', async () => {
    const t = await dbTestApp();
    try {
      expect(metaSchema.parse((await t.app.inject('/api/meta')).json()).judgeAccess).toBe(false);
      expect(status(await session(t.app, JUDGE))).toEqual([401, 'E_ACCESS_DENIED']);
      await expect(signUp(t.app, { email: JUDGE_EMAIL })).rejects.toThrow(/409.*E_EMAIL_TAKEN/);
    } finally {
      await t.close();
    }
  });
});
