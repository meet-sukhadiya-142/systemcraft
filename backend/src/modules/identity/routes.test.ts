import { schema } from '@systemcraft/db';
import { testDatabaseUrl } from '@systemcraft/db/testing';
import {
  createProjectResponseSchema,
  errorEnvelopeSchema,
  listMembersResponseSchema,
  listProjectsResponseSchema,
  meSchema,
  metaSchema,
  projectDetailSchema,
  versionDetailSchema,
} from '@systemcraft/domain';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dbTestApp, signUp, TEST_ACCESS_CODE, TEST_PASSWORD, testEnv } from '#core/testing.js';
import { JUDGE_EMAIL } from './sessions.js';

// Module 06 core subset (CONTRACTS §5.1): accounts, sessions, onboarding and per-project sharing.

const code = (response: LightMyRequestResponse) => errorEnvelopeSchema.parse(response.json()).code;
const status = (response: LightMyRequestResponse) =>
  response.statusCode < 400 ? response.statusCode : [response.statusCode, code(response)];

describe.skipIf(!testDatabaseUrl())('accounts, sessions and sharing', () => {
  let t: Awaited<ReturnType<typeof dbTestApp>>;
  beforeAll(async () => {
    t = await dbTestApp();
  });
  afterAll(async () => t?.close());

  type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  const call = (cookie: string, method: Method, url: string, payload?: unknown, ip = '127.0.0.1') =>
    t.app.inject({
      method,
      url,
      payload: payload as never,
      headers: { cookie },
      remoteAddress: ip,
    });
  const login = (email: string, password: string, ip: string, cookie = '') =>
    call(cookie, 'POST', '/api/auth/login', { email, password }, ip);

  describe('sign-up and sign-in', () => {
    it('creates an account, sets a strict HttpOnly cookie and stores only a scrypt hash', async () => {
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
      const me = meSchema.parse(response.json());
      expect(me.user).toMatchObject({
        email: 'ada.lovelace@example.com',
        firstName: 'Ada',
        lastName: 'Lovelace',
      });
      expect(me.onboarding.tours).toEqual({ home: 'not_started', editor: 'not_started' });
      const cookie = response.cookies.find((c) => c.name === 'sc_session')!;
      expect(cookie).toMatchObject({
        httpOnly: true,
        sameSite: 'Strict',
        path: '/',
        maxAge: 43200,
      });

      const [row] = await t.db.db
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, me.user.userId));
      expect(row!.passwordHash).toMatch(/^scrypt\$15\$8\$3\$/);
      expect(row!.passwordHash).not.toContain(TEST_PASSWORD);

      const again = await call(`sc_session=${cookie.value}`, 'GET', '/api/me');
      expect(meSchema.parse(again.json()).user.userId).toBe(me.user.userId);
    });

    it('refuses a taken email whatever its case', async () => {
      await signUp(t.app, { email: 'taken@example.com' });
      const response = await t.app.inject({
        method: 'POST',
        url: '/api/auth/signup',
        payload: {
          firstName: 'A',
          lastName: 'B',
          email: 'TAKEN@example.com',
          password: TEST_PASSWORD,
        },
      });
      expect(status(response)).toEqual([409, 'E_EMAIL_TAKEN']);
    });

    it('refuses short passwords and the email as password with E_WEAK_PASSWORD', async () => {
      const attempt = (email: string, password: string) =>
        t.app.inject({
          method: 'POST',
          url: '/api/auth/signup',
          payload: { firstName: 'A', lastName: 'B', email, password },
        });
      expect(status(await attempt('short@example.com', 'too-short'))).toEqual([
        422,
        'E_WEAK_PASSWORD',
      ]);
      expect(status(await attempt('same@example.com', 'Same@Example.com'))).toEqual([
        422,
        'E_WEAK_PASSWORD',
      ]);
      const blank = await t.app.inject({
        method: 'POST',
        url: '/api/auth/signup',
        payload: {
          firstName: '   ',
          lastName: 'B',
          email: 'blank@example.com',
          password: TEST_PASSWORD,
        },
      });
      expect(status(blank)).toEqual([422, 'E_VALIDATION']);
    });

    it('answers a wrong password and an unknown email alike', async () => {
      const { email } = await signUp(t.app);
      const wrong = await login(email, 'not-the-password', '10.0.0.1');
      const unknown = await login('nobody@example.com', TEST_PASSWORD, '10.0.0.1');
      expect(status(wrong)).toEqual([401, 'E_INVALID_CREDENTIALS']);
      expect(unknown.json()).toEqual(wrong.json());
    });

    it('signs in with any email case, rotates the session and signs out for real', async () => {
      const { email, cookie: first } = await signUp(t.app);
      const response = await login(email.toUpperCase(), TEST_PASSWORD, '10.0.0.2', first);
      expect(response.statusCode).toBe(200);
      expect(meSchema.parse(response.json()).user.email).toBe(email);
      const second = `sc_session=${response.cookies.find((c) => c.name === 'sc_session')!.value}`;
      // The cookie from before this sign-in is revoked.
      expect(status(await call(first, 'GET', '/api/me'))).toEqual([401, 'E_UNAUTHENTICATED']);
      expect((await call(second, 'GET', '/api/me')).statusCode).toBe(200);

      const logout = await call(second, 'POST', '/api/auth/logout');
      expect(logout.statusCode).toBe(204);
      expect(logout.cookies.find((c) => c.name === 'sc_session')?.value).toBe('');
      // Replaying the old cookie after sign-out fails: the session row is revoked.
      expect(status(await call(second, 'GET', '/api/me'))).toEqual([401, 'E_UNAUTHENTICATED']);
    });

    it('blocks the sixth failure per email with 429 and Retry-After, even from new addresses', async () => {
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
      const response = await call(cookie, 'PATCH', '/api/me/onboarding', {
        tour: 'home',
        status: 'completed',
      });
      expect(meSchema.parse(response.json()).onboarding.tours).toEqual({
        home: 'completed',
        editor: 'not_started',
      });
      const me = meSchema.parse((await call(cookie, 'GET', '/api/me')).json());
      expect(me.onboarding.tours.home).toBe('completed');
    });
  });

  describe('per-project sharing', () => {
    let owner: Awaited<ReturnType<typeof signUp>>;
    let guest: Awaited<ReturnType<typeof signUp>>;
    let stranger: Awaited<ReturnType<typeof signUp>>;
    let projectId: string;
    let headId: string;

    beforeAll(async () => {
      owner = await signUp(t.app, { firstName: 'Olive', lastName: 'Owner' });
      guest = await signUp(t.app, { firstName: 'Gus', lastName: 'Guest' });
      stranger = await signUp(t.app);
      const created = createProjectResponseSchema.parse(
        (
          await call(owner.cookie, 'POST', '/api/projects', { name: 'Checkout', sample: 'I1' })
        ).json(),
      );
      projectId = created.project.projectId;
      headId = created.version.versionId;
    });

    const list = async (cookie: string, scope: 'mine' | 'shared') =>
      listProjectsResponseSchema.parse(
        (await call(cookie, 'GET', `/api/projects?scope=${scope}`)).json(),
      ).projects;

    const saveAs = async (cookie: string) => {
      const detail = versionDetailSchema.parse(
        (await call(owner.cookie, 'GET', `/api/versions/${headId}`)).json(),
      );
      return call(cookie, 'POST', `/api/projects/${projectId}/versions`, {
        parentId: headId,
        clientRev: 1,
        doc: detail.doc,
        inputOrigins: {},
      });
    };

    it('keeps projects private until shared', async () => {
      const mine = await list(owner.cookie, 'mine');
      expect(mine.map((p) => [p.projectId, p.role, p.owner.firstName])).toEqual([
        [projectId, 'owner', 'Olive'],
      ]);
      expect(await list(guest.cookie, 'mine')).toEqual([]);
      expect(await list(guest.cookie, 'shared')).toEqual([]);
      expect(status(await call(guest.cookie, 'GET', `/api/projects/${projectId}`))).toEqual([
        404,
        'E_NOT_FOUND',
      ]);
      expect(status(await call(guest.cookie, 'GET', `/api/versions/${headId}`))).toEqual([
        404,
        'E_NOT_FOUND',
      ]);
      expect(status(await saveAs(guest.cookie))).toEqual([404, 'E_NOT_FOUND']);
    });

    it('lets the owner share by email; a viewer reads but cannot change anything', async () => {
      const shared = await call(owner.cookie, 'POST', `/api/projects/${projectId}/members`, {
        email: guest.email.toUpperCase(),
        role: 'viewer',
      });
      expect(shared.statusCode).toBe(200);
      expect(
        listMembersResponseSchema.parse(shared.json()).members.map((m) => [m.firstName, m.role]),
      ).toEqual([
        ['Olive', 'owner'],
        ['Gus', 'viewer'],
      ]);

      const sharedList = await list(guest.cookie, 'shared');
      expect(sharedList.map((p) => [p.projectId, p.role, p.owner.email])).toEqual([
        [projectId, 'viewer', owner.email],
      ]);
      const detail = projectDetailSchema.parse(
        (await call(guest.cookie, 'GET', `/api/projects/${projectId}`)).json(),
      );
      expect(detail.project.role).toBe('viewer');
      expect((await call(guest.cookie, 'GET', `/api/versions/${headId}`)).statusCode).toBe(200);
      expect(
        (await call(guest.cookie, 'GET', `/api/projects/${projectId}/versions`)).statusCode,
      ).toBe(200);
      expect(
        (await call(guest.cookie, 'GET', `/api/projects/${projectId}/members`)).statusCode,
      ).toBe(200);

      const forbidden = [403, 'E_FORBIDDEN_ROLE'];
      expect(status(await saveAs(guest.cookie))).toEqual(forbidden);
      expect(
        status(
          await call(guest.cookie, 'PATCH', `/api/projects/${projectId}`, { name: 'Mine now' }),
        ),
      ).toEqual(forbidden);
      expect(
        status(
          await call(guest.cookie, 'PUT', `/api/projects/${projectId}/head`, {
            versionId: headId,
            expectedHeadVersionId: headId,
          }),
        ),
      ).toEqual(forbidden);
      expect(
        status(
          await call(guest.cookie, 'POST', '/api/engine/runs', { projectId, versionId: headId }),
        ),
      ).toEqual(forbidden);
      expect(
        status(
          await call(guest.cookie, 'POST', `/api/projects/${projectId}/members`, {
            email: stranger.email,
            role: 'editor',
          }),
        ),
      ).toEqual(forbidden);
    });

    it('hides runs from non-members', async () => {
      const head = projectDetailSchema.parse(
        (await call(owner.cookie, 'GET', `/api/projects/${projectId}`)).json(),
      ).head!;
      expect((await call(guest.cookie, 'GET', `/api/engine/runs/${head.runId}`)).statusCode).toBe(
        200,
      );
      expect(status(await call(stranger.cookie, 'GET', `/api/engine/runs/${head.runId}`))).toEqual([
        404,
        'E_NOT_FOUND',
      ]);
    });

    it('lets an editor save once promoted', async () => {
      const promoted = await call(
        owner.cookie,
        'PATCH',
        `/api/projects/${projectId}/members/${guest.me.user.userId}`,
        { role: 'editor' },
      );
      expect(promoted.statusCode).toBe(200);
      const saved = await saveAs(guest.cookie);
      expect(saved.statusCode).toBe(201);
      headId = saved.json<{ versionId: string }>().versionId;
      expect((await list(guest.cookie, 'shared'))[0]!.role).toBe('editor');
      // Editors change the design but don't share it.
      expect(
        status(
          await call(guest.cookie, 'POST', `/api/projects/${projectId}/members`, {
            email: stranger.email,
            role: 'viewer',
          }),
        ),
      ).toEqual([403, 'E_FORBIDDEN_ROLE']);
    });

    it('explains unknown emails, self-shares and owner changes', async () => {
      const members = `/api/projects/${projectId}/members`;
      const unknown = await call(owner.cookie, 'POST', members, {
        email: 'not-signed-up@example.com',
        role: 'viewer',
      });
      expect(status(unknown)).toEqual([404, 'E_NOT_FOUND']);
      expect(unknown.json().details).toEqual([{ field: '/email' }]);
      expect(
        status(await call(owner.cookie, 'POST', members, { email: owner.email, role: 'editor' })),
      ).toEqual([422, 'E_VALIDATION']);
      expect(
        status(await call(owner.cookie, 'DELETE', `${members}/${owner.me.user.userId}`)),
      ).toEqual([403, 'E_FORBIDDEN_ROLE']);
      expect(
        status(
          await call(owner.cookie, 'PATCH', `${members}/${owner.me.user.userId}`, {
            role: 'viewer',
          }),
        ),
      ).toEqual([403, 'E_FORBIDDEN_ROLE']);
    });

    it('lets a member leave, after which the project is gone for them', async () => {
      const left = await call(
        guest.cookie,
        'DELETE',
        `/api/projects/${projectId}/members/${guest.me.user.userId}`,
      );
      expect(left.statusCode).toBe(204);
      expect(await list(guest.cookie, 'shared')).toEqual([]);
      expect(status(await call(guest.cookie, 'GET', `/api/projects/${projectId}`))).toEqual([
        404,
        'E_NOT_FOUND',
      ]);
    });
  });
});

describe.skipIf(!testDatabaseUrl())('sign-up gate on preview', () => {
  const ACCESS = 'preview-team-access-code-24';
  let t: Awaited<ReturnType<typeof dbTestApp>>;
  beforeAll(async () => {
    t = await dbTestApp({ env: testEnv({ APP_ENV: 'preview', APP_ACCESS_CODE: ACCESS }) });
  });
  afterAll(async () => t?.close());

  const signup = (accessCode?: string, email = 'gate@example.com', headers = {}) =>
    t.app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      headers,
      payload: {
        firstName: 'P',
        lastName: 'Q',
        email,
        password: TEST_PASSWORD,
        ...(accessCode ? { accessCode } : {}),
      },
    });

  it('reports the gate in /api/meta and needs the team code to sign up', async () => {
    const meta = metaSchema.parse((await t.app.inject('/api/meta')).json());
    expect(meta.signup.accessCodeRequired).toBe(true);
    expect(status(await signup())).toEqual([401, 'E_ACCESS_DENIED']);
    expect(status(await signup('wrong-code-but-long-enough'))).toEqual([401, 'E_ACCESS_DENIED']);
    const ok = await signup(ACCESS);
    expect(ok.statusCode).toBe(201);
  });

  it('marks the cookie Secure only over HTTPS, so the plain-HTTP VM preview still signs in', async () => {
    const http = await signup(ACCESS, 'http@example.com');
    const plain = http.cookies.find((c) => c.name === 'sc_session')!;
    expect(plain.secure).toBeUndefined();
    const me = await t.app.inject({ url: '/api/me', cookies: { sc_session: plain.value } });
    expect(me.statusCode).toBe(200);

    const https = await signup(ACCESS, 'https@example.com', { 'x-forwarded-proto': 'https' });
    expect(https.cookies.find((c) => c.name === 'sc_session')!.secure).toBe(true);
  });
});

describe.skipIf(!testDatabaseUrl())('IAM-FR-13 judge access', () => {
  const JUDGE = 'judge-access-code-for-the-demo-24';
  const session = (app: FastifyInstance, accessCode: string, ip = '10.9.0.1') =>
    app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { accessCode },
      remoteAddress: ip,
    });

  describe('on crest', () => {
    let t: Awaited<ReturnType<typeof dbTestApp>>;
    beforeAll(async () => {
      t = await dbTestApp({ env: { ...testEnv(), appEnv: 'crest', judgeAccessCode: JUDGE } });
    });
    afterAll(async () => t?.close());

    it('opens a guest session whose projects are judge-scoped, shared by every judge', async () => {
      expect(metaSchema.parse((await t.app.inject('/api/meta')).json()).judgeAccess).toBe(true);
      const first = await session(t.app, JUDGE);
      expect(first.statusCode).toBe(200);
      expect(meSchema.parse(first.json()).user).toMatchObject({
        firstName: 'Judges',
        email: JUDGE_EMAIL,
      });
      const cookieA = `sc_session=${first.cookies.find((c) => c.name === 'sc_session')!.value}`;
      const created = await t.app.inject({
        method: 'POST',
        url: '/api/projects',
        headers: { cookie: cookieA },
        payload: { name: 'Judge demo', sample: 'I1' },
      });
      const project = createProjectResponseSchema.parse(created.json()).project;
      expect(project.accessScope).toBe('judge');

      const second = await session(t.app, JUDGE, '10.9.0.2');
      const cookieB = `sc_session=${second.cookies.find((c) => c.name === 'sc_session')!.value}`;
      const list = listProjectsResponseSchema.parse(
        (await t.app.inject({ url: '/api/projects', headers: { cookie: cookieB } })).json(),
      );
      expect(list.projects.map((p) => p.projectId)).toContain(project.projectId);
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
