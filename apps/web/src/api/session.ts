import type { SessionResponse } from '@systemcraft/domain';
import { ApiError, apiFetch, apiRequest, clearSessionExpired } from './client';

// CONTRACTS §5.1: an access code buys an HttpOnly session cookie; the SPA never sees the cookie itself.

export async function login(accessCode: string): Promise<void> {
  await apiRequest<void>('/api/session', {
    method: 'POST',
    body: { accessCode },
    reportUnauthenticated: false,
  });
  clearSessionExpired();
}

/** Ends the session; an already expired one counts as logged out. */
export async function logout(): Promise<void> {
  try {
    await apiRequest<void>('/api/session', { method: 'DELETE', reportUnauthenticated: false });
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 401)) {
      throw error;
    }
  }
}

/** The current session, or null when there is none (401). */
export async function getSession(): Promise<SessionResponse | null> {
  try {
    return await apiFetch<SessionResponse>('/api/session', { reportUnauthenticated: false });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return null;
    }
    throw error;
  }
}

/** A same-origin path to return to after login; anything else falls back to the start screen. */
export function safeNextPath(next: string | null): string {
  return next !== null && next.startsWith('/') && !next.startsWith('//') && next !== '/login'
    ? next
    : '/';
}
