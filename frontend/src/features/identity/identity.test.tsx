import type { Me } from '@systemcraft/domain';
import auditList from '@systemcraft/domain/fixtures/api/audit.list.json' with { type: 'json' };
import created from '@systemcraft/domain/fixtures/api/invitation-create-response.json' with { type: 'json' };
import preview from '@systemcraft/domain/fixtures/api/invitation-preview.json' with { type: 'json' };
import invitations from '@systemcraft/domain/fixtures/api/invitations.list.json' with { type: 'json' };
import meUser from '@systemcraft/domain/fixtures/api/me.user.json' with { type: 'json' };
import meta from '@systemcraft/domain/fixtures/api/meta.preview.json' with { type: 'json' };
import sessions from '@systemcraft/domain/fixtures/api/sessions.list.json' with { type: 'json' };
import settings from '@systemcraft/domain/fixtures/api/settings.workspace.json' with { type: 'json' };
import members from '@systemcraft/domain/fixtures/api/workspace-members.json' with { type: 'json' };
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignUpPage } from '@/features/auth';
import { ApiError } from '@/shared/api/client';
import { keys } from '@/shared/api/queries';
import { TooltipProvider } from '@/shared/ui';
import { InvitePage } from './InvitePage';
import { workspaceOfMissing } from './SwitchWorkspaceOffer';
import { WorkspaceSettingsPage } from './WorkspaceSettingsPage';
import { CreateWorkspaceDialog, limitWorkspaceName, WorkspaceSwitcher } from './WorkspaceSwitcher';

// IAM-07 against the committed IAM-01 fixtures: the switcher, the invitation journey and the settings page.

const ME = meUser as Me;
const asViewer: Me = { ...ME, activeWorkspace: { ...ME.activeWorkspace, role: 'viewer' } };

type Call = { method: string; path: string; body: unknown };
let calls: Call[] = [];
let routes: Record<string, (body: unknown) => { status: number; json?: unknown }> = {};

beforeEach(() => {
  calls = [];
  routes = {};
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    const handler = routes[`${method} ${path.split('?')[0]}`];
    const answer = handler
      ? handler(body)
      : { status: 404, json: { code: 'E_NOT_FOUND', message: 'No route' } };
    return new Response(answer.json === undefined ? null : JSON.stringify(answer.json), {
      status: answer.status,
      headers: { 'content-type': 'application/json' },
    });
  });
});
afterEach(() => vi.unstubAllGlobals());

function Where() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname + location.search}</div>;
}

function mount(ui: ReactNode, { me = ME as Me | null, at = '/' } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(keys.me, me);
  client.setQueryData(keys.meta, {
    ...meta,
    signup: { accessCodeRequired: false, invitationRequired: false },
  });
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <MemoryRouter initialEntries={[at]}>
          <Routes>
            <Route
              path="*"
              element={
                <>
                  {ui}
                  <Where />
                </>
              }
            />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

describe('IAM-07 · workspace switcher', () => {
  it('lists every workspace with its role, and switching sends PUT /api/me/active-workspace', async () => {
    routes['PUT /api/me/active-workspace'] = (body) => ({
      status: 200,
      json: {
        ...ME,
        activeWorkspace: ME.workspaces.find(
          (w) => w.workspaceId === (body as { workspaceId: string }).workspaceId,
        ),
      },
    });
    mount(<WorkspaceSwitcher />, { at: '/p/prj_checkoutapi23456' });
    const user = userEvent.setup();
    await user.click(
      screen.getByRole('button', { name: /Workspace Ada's workspace, your role Owner/ }),
    );
    expect(screen.getByRole('menuitem', { name: /Platform team/ })).toHaveTextContent('Editor');
    await user.click(screen.getByRole('menuitem', { name: /Platform team/ }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'PUT',
        path: '/api/me/active-workspace',
        body: { workspaceId: 'wsp_platformteam2345' },
      }),
    );
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/$/));
  });

  it('ACC-08 a page visit re-reads the account, so a workspace deleted by its owner leaves the header', async () => {
    const team = ME.workspaces[1]!;
    routes['GET /api/me'] = () => ({
      status: 200,
      json: { ...ME, activeWorkspace: team, workspaces: [team] },
    });
    mount(<WorkspaceSwitcher />);
    expect(
      await screen.findByRole('button', { name: /Workspace Platform team, your role Editor/ }),
    ).toBeInTheDocument();
  });

  it('ACC-10 workspace names are capped at 80 code points, so 80 emoji fit', () => {
    const rocket = '\u{1f680}';
    expect([...limitWorkspaceName(rocket.repeat(81))]).toHaveLength(80);
    expect(limitWorkspaceName(rocket.repeat(80))).toBe(rocket.repeat(80));
    mount(<CreateWorkspaceDialog open onOpenChange={() => {}} />);
    expect(screen.getByLabelText('Workspace name')).not.toHaveAttribute('maxlength');
  });

  it('IAM-FR-17 · a 404 that names another workspace of the user offers to switch', () => {
    const error = new ApiError(404, 'E_NOT_FOUND', 'In another workspace', [
      { field: 'projectId', workspaceId: 'wsp_platformteam2345', workspaceName: 'Platform team' },
    ]);
    expect(workspaceOfMissing(error)).toEqual({
      workspaceId: 'wsp_platformteam2345',
      workspaceName: 'Platform team',
    });
    expect(workspaceOfMissing(new ApiError(404, 'E_NOT_FOUND', 'Gone'))).toBeNull();
  });
});

describe('IAM-07 · invitation journey', () => {
  it('signed out: shows the workspace, inviter and role, and leads to sign-up with the token', async () => {
    routes['GET /api/invitations/tok'] = () => ({ status: 200, json: preview });
    mount(
      <Routes>
        <Route path="/invite/:token" element={<InvitePage />} />
      </Routes>,
      { me: null, at: '/invite/tok' },
    );
    expect(
      await screen.findByRole('heading', { name: "Join Ada's workspace" }),
    ).toBeInTheDocument();
    expect(screen.getByText('Editor')).toBeInTheDocument();
    expect(screen.getByText(/Ada Lovelace invited you/)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: /Create an account/ }));
    expect(screen.getByTestId('location')).toHaveTextContent('/signup?invite=tok');
  });

  it('an invalid link explains itself and offers no accept', async () => {
    routes['GET /api/invitations/tok'] = () => ({
      status: 404,
      json: { code: 'E_INVITE_INVALID', message: 'Invalid', details: [] },
    });
    mount(
      <Routes>
        <Route path="/invite/:token" element={<InvitePage />} />
      </Routes>,
      { me: ME, at: '/invite/tok' },
    );
    expect(await screen.findByText('This invitation is not valid')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Accept/ })).not.toBeInTheDocument();
  });

  it('signed in: Accept joins and opens the project the invitation names', async () => {
    routes['GET /api/invitations/tok'] = () => ({ status: 200, json: { ...preview, email: null } });
    routes['POST /api/invitations/tok/accept'] = () => ({
      status: 200,
      json: { workspaceId: 'wsp_adaworkspace234a', projectId: 'prj_checkoutapi23456' },
    });
    routes['GET /api/me'] = () => ({ status: 200, json: ME });
    mount(
      <Routes>
        <Route path="/invite/:token" element={<InvitePage />} />
      </Routes>,
      { me: ME, at: '/invite/tok' },
    );
    await userEvent.setup().click(await screen.findByRole('button', { name: /Accept and open/ }));
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/p/prj_checkoutapi23456'),
    );
  });

  it('ACC-01 signed in as a member already: says so and opens the workspace without a new role', async () => {
    const team = ME.workspaces[1]!;
    routes['GET /api/invitations/tok'] = () => ({
      status: 200,
      json: { ...preview, workspaceId: team.workspaceId, role: 'admin', email: null },
    });
    routes['POST /api/invitations/tok/accept'] = () => ({
      status: 200,
      json: { workspaceId: team.workspaceId, projectId: null },
    });
    routes['GET /api/me'] = () => ({ status: 200, json: ME });
    mount(
      <Routes>
        <Route path="/invite/:token" element={<InvitePage />} />
      </Routes>,
      { me: ME, at: '/invite/tok' },
    );
    expect(await screen.findByText(/You are already an/)).toHaveTextContent(
      `You are already an ${team.role} in`,
    );
    expect(screen.getByText(/This link does not change your role/)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: /^Open / }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/$/));
  });

  it('sign-up through the link sends the token, needs no access code and fixes the email', async () => {
    routes['GET /api/invitations/tok'] = () => ({ status: 200, json: preview });
    routes['POST /api/auth/signup'] = () => ({ status: 201, json: ME });
    mount(<SignUpPage />, { me: null, at: '/signup?invite=tok' });
    const email = await screen.findByLabelText('Work email');
    await waitFor(() => expect(email).toHaveValue('grace@example.com'));
    expect(email).toHaveAttribute('readonly');
    expect(screen.queryByLabelText('Access code')).not.toBeInTheDocument();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('First name'), 'Grace');
    await user.type(screen.getByLabelText('Last name'), 'Hopper');
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery');
    await user.click(screen.getByRole('button', { name: /Create account/ }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/api/auth/signup')?.body).toMatchObject({
        email: 'grace@example.com',
        invitationToken: 'tok',
      }),
    );
  });
});

describe('IAM-07 · workspace settings', () => {
  const settingsRoutes = () => {
    routes['GET /api/workspaces/wsp_adaworkspace234a/members'] = () => ({
      status: 200,
      json: members,
    });
    routes['GET /api/workspaces/wsp_adaworkspace234a/invitations'] = () => ({
      status: 200,
      json: invitations,
    });
    routes['GET /api/workspaces/wsp_adaworkspace234a/settings'] = () => ({
      status: 200,
      json: settings,
    });
    routes['GET /api/workspaces/wsp_adaworkspace234a/audit'] = () => ({
      status: 200,
      json: auditList,
    });
    routes['GET /api/me/sessions'] = () => ({ status: 200, json: sessions });
  };

  it('an owner sees members with roles, creates an invitation link with Copy, and the activity', async () => {
    settingsRoutes();
    routes['POST /api/workspaces/wsp_adaworkspace234a/invitations'] = () => ({
      status: 201,
      json: created,
    });
    mount(<WorkspaceSettingsPage />);
    expect(await screen.findByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Role for Grace Hopper' })).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Create link/ }));
    const link = await screen.findByLabelText(/Send this link to your teammate/);
    expect(link).toHaveValue(created.url);
    expect(screen.getByRole('button', { name: 'Copy the invitation link' })).toBeInTheDocument();
    // The workspace's default invitation role (module 07) is pre-selected.
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
      role: settings.values['workspace.defaultInviteRole'],
    });
    expect(await screen.findByRole('heading', { name: 'Activity' })).toBeInTheDocument();
  });

  it('ACC-03 removing a member asks for confirmation first', async () => {
    settingsRoutes();
    routes['DELETE /api/workspaces/wsp_adaworkspace234a/members/usr_gracehopper23456'] = () => ({
      status: 204,
    });
    mount(<WorkspaceSettingsPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Remove Grace Hopper' }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    expect(screen.getByText('Remove Grace?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Remove Grace Hopper' }));
    await user.click(screen.getByRole('button', { name: /^Remove$/ }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'DELETE',
        path: '/api/workspaces/wsp_adaworkspace234a/members/usr_gracehopper23456',
        body: undefined,
      }),
    );
  });

  it('an owner changes the default AI effort; levels above the platform cap are off', async () => {
    settingsRoutes();
    routes['PATCH /api/workspaces/wsp_adaworkspace234a/settings'] = () => ({
      status: 200,
      json: settings,
    });
    Element.prototype.scrollIntoView ??= vi.fn();
    mount(<WorkspaceSettingsPage />);
    const select = await screen.findByRole('combobox', { name: 'Default AI effort' });
    const user = userEvent.setup();
    await user.click(select);
    // The fixture caps the platform at 'high', so Advanced stays listed but unselectable.
    expect(screen.getByRole('option', { name: /^Advanced/ })).toHaveAttribute('data-disabled');
    await user.click(screen.getByRole('option', { name: /^High/ }));
    expect(
      calls.find(
        (c) => c.method === 'PATCH' && c.path === '/api/workspaces/wsp_adaworkspace234a/settings',
      )?.body,
    ).toMatchObject({ patch: { 'ai.effort': 'high' } });
  });

  it('a viewer sees the members read-only, with no invitations, activity or role controls', async () => {
    settingsRoutes();
    mount(<WorkspaceSettingsPage />, { me: asViewer });
    expect(await screen.findByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /Role for/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Invitations' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Activity' })).not.toBeInTheDocument();
    expect(
      screen.getByRole('combobox', { name: 'Default role for new invitations' }),
    ).toBeDisabled();
  });
});
