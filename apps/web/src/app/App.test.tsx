import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { apiError, fixtures, mockFetch, signedInRoutes, type MockRoutes } from '../../test/api';
import { renderApp } from '../../test/render';
import { clearSessionExpired, setUnauthenticatedHandler } from '../api/client';
import { SIMULATED_AI_TEXT } from './SimulatedAiBanner';

// E2-D1-01: session gate, login errors, the persistent "Simulated AI" banner, the footer and the start screen.

afterEach(() => {
  setUnauthenticatedHandler(null);
  clearSessionExpired();
});

function signedOut(extra: MockRoutes = {}): MockRoutes {
  return {
    ...signedInRoutes(),
    'GET /api/session': apiError(401, 'E_UNAUTHENTICATED', 'Log in with the access code first'),
    ...extra,
  };
}

async function submitCode(code: string) {
  fireEvent.change(await screen.findByLabelText('Access code'), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
}

describe('app shell', () => {
  it('sends a visitor without a session to /login and shows the Simulated AI banner there', async () => {
    mockFetch(signedOut());
    const { router } = renderApp('/');
    await screen.findByRole('form', { name: 'Log in' });
    expect(router.state.location.pathname).toBe('/login');
    expect(await screen.findByText(SIMULATED_AI_TEXT)).toBeTruthy();
  });

  it('shows the server message for a wrong code and the retry delay on 429', async () => {
    let attempts = 0;
    mockFetch(
      signedOut({
        'POST /api/session': () => {
          attempts += 1;
          return attempts === 1
            ? apiError(401, 'E_ACCESS_DENIED', 'The access code is not valid')
            : apiError(
                429,
                'E_RATE_LIMITED',
                'Too many failed attempts.',
                {},
                { 'retry-after': '317' },
              );
        },
      }),
    );
    renderApp('/login');
    await submitCode('wrong-code-1');
    expect((await screen.findByRole('alert')).textContent).toBe('The access code is not valid');
    await submitCode('wrong-code-2');
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        'Too many failed attempts. Try again in 317 s.',
      ),
    );
  });

  it('logs in with the team code, reaches the start screen and keeps the banner and footer', async () => {
    let loggedIn = false;
    const { calls } = mockFetch(
      signedOut({
        'POST /api/session': () => {
          loggedIn = true;
          return { status: 204 };
        },
        'GET /api/session': () =>
          loggedIn
            ? { body: fixtures.session }
            : apiError(401, 'E_UNAUTHENTICATED', 'Log in with the access code first'),
      }),
    );
    const { router } = renderApp('/');
    await submitCode('team-code-123');
    await screen.findByRole('heading', { name: 'Your projects' });
    expect(router.state.location.pathname).toBe('/');
    expect(calls.find((call) => call.method === 'POST')?.body).toEqual({
      accessCode: 'team-code-123',
    });
    const list = await screen.findByRole('list', { name: 'Projects' });
    expect(
      within(list)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual([expect.stringContaining('I1 sample'), expect.stringContaining('Untitled')]);
    expect(screen.getByText(SIMULATED_AI_TEXT)).toBeTruthy();
    const footer = screen.getByRole('contentinfo', { name: 'Build and versions' });
    expect(footer.textContent).toContain('env local');
    expect(footer.textContent).toContain(`engine ${fixtures.meta.versions.engine}`);
    expect(footer.textContent).toContain(`pricing ${fixtures.meta.versions.pricingSnapshot}`);
  });

  it('hides the banner when the server reports live AI', async () => {
    mockFetch({
      ...signedInRoutes(),
      'GET /api/meta': { body: { ...fixtures.meta, aiMode: 'live', routesVerified: true } },
    });
    renderApp('/');
    await screen.findByRole('heading', { name: 'Your projects' });
    await screen.findByText('env', { exact: false });
    expect(screen.queryByText(SIMULATED_AI_TEXT)).toBeNull();
  });

  it('creates a blank project and opens it', async () => {
    const { calls } = mockFetch({
      ...signedInRoutes(),
      'POST /api/projects': { status: 201, body: fixtures.createProject },
      'GET /api/projects/:id': { body: fixtures.getProject },
      'GET /api/versions/:vid': { body: fixtures.versionDetail },
    });
    const { router } = renderApp('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Create blank project' }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/p/${fixtures.createProject.project.projectId}`),
    );
    expect(calls.find((call) => call.method === 'POST')?.body).toEqual({
      name: 'Untitled project',
      sample: null,
    });
  });

  it('redirects to /login when the session expires mid-work and returns afterwards', async () => {
    let expired = true;
    mockFetch({
      ...signedInRoutes(),
      'GET /api/projects/:id': () =>
        expired
          ? apiError(401, 'E_UNAUTHENTICATED', 'Log in with the access code first')
          : { body: fixtures.getProject },
      'GET /api/versions/:vid': { body: fixtures.versionDetail },
      'POST /api/session': () => {
        expired = false;
        return { status: 204 };
      },
    });
    const { router } = renderApp('/p/prj_ikq2ma7xhsb6vg5g');
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(router.state.location.search).toBe(
      `?next=${encodeURIComponent('/p/prj_ikq2ma7xhsb6vg5g')}`,
    );
    await submitCode('team-code-123');
    await waitFor(() => expect(router.state.location.pathname).toBe('/p/prj_ikq2ma7xhsb6vg5g'));
  });
});
