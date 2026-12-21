import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, mockFetch } from '../../test/api';
import {
  ApiError,
  apiFetch,
  clearSessionExpired,
  errorMessage,
  isSessionExpired,
  setUnauthenticatedHandler,
} from './client';

// E2-D1-01: non-2xx responses become ApiError {status, code, message, details, nodeId, edgeId, requestId,
// retryAfterSec} (CONTRACTS §4).

afterEach(() => {
  setUnauthenticatedHandler(null);
  clearSessionExpired();
});

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) {
      return error;
    }
    throw error;
  }
  throw new Error('expected an ApiError');
}

describe('apiFetch', () => {
  it('maps the error envelope and the x-request-id header', async () => {
    mockFetch({
      'POST /api/projects/:id/versions': apiError(
        409,
        'E_STALE_PARENT',
        'Head moved',
        {
          details: [{ field: '/parentId', expected: 'ver_a', actual: 'ver_b' }],
          nodeId: 'db',
          edgeId: 'app__db',
        },
        { 'x-request-id': 'req_abcdefghijklmnop' },
      ),
    });
    const error = await failure(
      apiFetch('/api/projects/prj_x/versions', { method: 'POST', body: {} }),
    );
    expect(error).toMatchObject({
      status: 409,
      code: 'E_STALE_PARENT',
      message: 'Head moved',
      details: [{ field: '/parentId', expected: 'ver_a', actual: 'ver_b' }],
      nodeId: 'db',
      edgeId: 'app__db',
      requestId: 'req_abcdefghijklmnop',
      retryAfterSec: null,
    });
  });

  it('reads the 429 wait from Retry-After, or from details when the header is absent', async () => {
    mockFetch({
      'POST /api/session': apiError(
        429,
        'E_RATE_LIMITED',
        'Too many attempts',
        {},
        { 'retry-after': '42' },
      ),
      'POST /api/jobs': apiError(429, 'E_RATE_LIMITED', 'Slow down', {
        details: [{ retryAfterSec: 7 }],
      }),
    });
    const fromHeader = await failure(apiFetch('/api/session', { method: 'POST', body: {} }));
    const fromDetails = await failure(apiFetch('/api/jobs', { method: 'POST', body: {} }));
    expect(fromHeader.retryAfterSec).toBe(42);
    expect(fromDetails.retryAfterSec).toBe(7);
    expect(errorMessage(fromHeader)).toBe('Too many attempts Try again in 42 s.');
  });

  it('maps a body that is not an envelope, and a network failure, to E_UNAVAILABLE', async () => {
    mockFetch({ 'GET /api/meta': { status: 502, body: 'Bad gateway' } });
    const proxy = await failure(apiFetch('/api/meta'));
    expect(proxy).toMatchObject({ status: 502, code: 'E_UNAVAILABLE' });

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const offline = await failure(apiFetch('/api/meta'));
    expect(offline).toMatchObject({ status: 0, code: 'E_UNAVAILABLE' });
  });

  it('reports the first 401 E_UNAUTHENTICATED once, after the caller sees the error', async () => {
    const handler = vi.fn();
    setUnauthenticatedHandler(handler);
    mockFetch({
      'GET /api/projects/:id': apiError(
        401,
        'E_UNAUTHENTICATED',
        'Log in with the access code first',
      ),
      'GET /api/session': apiError(401, 'E_UNAUTHENTICATED', 'Log in with the access code first'),
    });
    await failure(apiFetch('/api/session', { reportUnauthenticated: false }));
    expect(isSessionExpired()).toBe(false);

    await failure(apiFetch('/api/projects/prj_x'));
    await failure(apiFetch('/api/projects/prj_y'));
    expect(isSessionExpired()).toBe(true);
    expect(handler).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(1));
  });
});
