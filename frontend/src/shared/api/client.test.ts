import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, setOnUnauthenticated } from './client';

const reply = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status, headers }));

afterEach(() => {
  vi.unstubAllGlobals();
  setOnUnauthenticated(undefined);
});

describe('api', () => {
  it('carries the request ID and the Retry-After wait on an error', async () => {
    vi.stubGlobal(
      'fetch',
      reply(
        429,
        { code: 'E_RATE_LIMITED', message: 'Slow down', details: [] },
        { 'x-request-id': 'req_1', 'retry-after': '42' },
      ),
    );
    const error = await api('POST', '/api/auth/login', {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'E_RATE_LIMITED', requestId: 'req_1', retryAfterSec: 42 });
  });

  it('falls back to the retry wait in the details', async () => {
    vi.stubGlobal(
      'fetch',
      reply(429, { code: 'E_RATE_LIMITED', message: 'x', details: [{ retryAfterSec: 7 }] }),
    );
    await expect(api('GET', '/api/projects')).rejects.toMatchObject({ retryAfterSec: 7 });
  });

  it('reports an ended session from any route except the account routes', async () => {
    const ended = vi.fn();
    setOnUnauthenticated(ended);
    vi.stubGlobal('fetch', reply(401, { code: 'E_UNAUTHENTICATED', message: 'Sign in' }));
    await expect(api('GET', '/api/me')).rejects.toBeInstanceOf(ApiError);
    await expect(api('POST', '/api/auth/login', {})).rejects.toBeInstanceOf(ApiError);
    expect(ended).not.toHaveBeenCalled();
    await expect(api('POST', '/api/projects/prj_1/versions', {})).rejects.toBeInstanceOf(ApiError);
    expect(ended).toHaveBeenCalledOnce();
  });
});
