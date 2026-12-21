import { afterEach, describe, expect, it } from 'vitest';
import { SESSION_MAX_AGE_SEC } from '../../src/modules/identity/access.js';
import { buildTestApp, login, sessionCookieOf, type TestApp } from '../support/app.js';
import { JUDGE_CODE, TEAM_CODE } from '../support/config.js';

let current: TestApp | undefined;

async function start(...args: Parameters<typeof buildTestApp>): Promise<TestApp> {
  current = await buildTestApp(...args);
  return current;
}

afterEach(async () => {
  await current?.app.close();
  current = undefined;
});

function attempt(test: TestApp, accessCode: string) {
  return test.app.inject({ method: 'POST', url: '/api/session', payload: { accessCode } });
}

describe('POST /api/session', () => {
  it('exchanges the team code for an HttpOnly, SameSite=Strict, 12 h cookie', async () => {
    const test = await start();
    const response = await attempt(test, TEAM_CODE);
    expect(response.statusCode).toBe(204);
    const cookie = response.cookies.find((entry) => entry.name === 'sc_session');
    expect(cookie).toMatchObject({
      httpOnly: true,
      sameSite: 'Strict',
      path: '/',
      maxAge: SESSION_MAX_AGE_SEC,
    });
    const session = await test.app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { cookie: sessionCookieOf(response) },
    });
    expect(session.statusCode).toBe(200);
    expect(session.json()).toEqual({
      scope: 'team',
      expiresAt: new Date(test.clock.now + SESSION_MAX_AGE_SEC * 1_000).toISOString(),
    });
  });

  it('rejects a wrong code with 401 E_ACCESS_DENIED and no cookie', async () => {
    const test = await start();
    const response = await attempt(test, 'not-the-team-code');
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'E_ACCESS_DENIED' });
    expect(response.cookies).toHaveLength(0);
  });

  it('blocks the sixth failure in ten minutes with 429 and Retry-After, even for the right code', async () => {
    const test = await start();
    for (let failure = 0; failure < 5; failure += 1) {
      expect((await attempt(test, `wrong-code-${failure}`)).statusCode).toBe(401);
    }
    const blocked = await attempt(test, TEAM_CODE);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toMatchObject({ code: 'E_RATE_LIMITED' });
    expect(Number(blocked.headers['retry-after'])).toBe(600);
    test.clock.now += 10 * 60_000;
    expect((await attempt(test, TEAM_CODE)).statusCode).toBe(204);
  });

  it('does not count a malformed body as an attempt', async () => {
    const test = await start();
    for (let failure = 0; failure < 6; failure += 1) {
      const response = await attempt(test, 'short');
      expect(response.statusCode).toBe(422);
      expect(response.json()).toMatchObject({ code: 'E_VALIDATION' });
    }
    expect((await attempt(test, TEAM_CODE)).statusCode).toBe(204);
  });

  it('accepts the judge code only on crest', async () => {
    const test = await start({ config: { judgeAccessCode: JUDGE_CODE } });
    expect((await attempt(test, JUDGE_CODE)).statusCode).toBe(401);
  });
});

describe('session lifetime', () => {
  it('expires after 12 h on the server, whatever the browser keeps', async () => {
    const test = await start();
    const cookie = await login(test.app);
    test.clock.now += SESSION_MAX_AGE_SEC * 1_000;
    const response = await test.app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { cookie },
    });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'E_UNAUTHENTICATED' });
  });

  it('logs out with DELETE /api/session', async () => {
    const test = await start();
    const cookie = await login(test.app);
    const response = await test.app.inject({
      method: 'DELETE',
      url: '/api/session',
      headers: { cookie },
    });
    expect(response.statusCode).toBe(204);
    const cleared = response.cookies.find((entry) => entry.name === 'sc_session');
    expect(cleared?.value).toBe('');
  });
});
