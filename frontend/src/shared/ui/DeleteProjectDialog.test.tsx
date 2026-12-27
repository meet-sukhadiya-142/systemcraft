import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canDeleteProject } from '@/shared/projects';
import { DeleteProjectDialog } from './DeleteProjectDialog';
import { TooltipProvider } from './overlay';

// D-49: typing the name confirms a delete; the server call is a soft delete, and the mocks here touch no network.

let calls: string[] = [];

beforeEach(() => {
  calls = [];
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    calls.push(`${init.method ?? 'GET'} ${path}`);
    return new Response(
      JSON.stringify({ projectId: 'prj_a', deletedAt: '2026-12-26T08:00:00.000Z' }),
      {
        status: 200,
        headers: { 'content-type': 'application/json' },
      },
    );
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mount(onDeleted = vi.fn(), beforeDelete?: () => Promise<boolean>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <DeleteProjectDialog
          project={{ projectId: 'prj_a', name: 'Flash sale' }}
          onOpenChange={() => {}}
          onDeleted={onDeleted}
          {...(beforeDelete ? { beforeDelete } : {})}
        />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  return onDeleted;
}

describe('delete a project', () => {
  it('B-DEL-07: the button stays off until the whole name is typed, then deletes', async () => {
    const onDeleted = mount();
    const button = screen.getByRole('button', { name: 'Delete project' });
    expect(button).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/to confirm/), 'Flash');
    expect(button).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/to confirm/), ' sale');
    expect(button).toBeEnabled();
    await userEvent.click(button);
    await waitFor(() =>
      expect(onDeleted).toHaveBeenCalledWith({ projectId: 'prj_a', name: 'Flash sale' }),
    );
    expect(calls).toContain('DELETE /api/projects/prj_a');
  });

  it('B-DEL-08: nothing is deleted when saving the latest edits first fails', async () => {
    const onDeleted = mount(vi.fn(), async () => false);
    await userEvent.type(screen.getByLabelText(/to confirm/), 'Flash sale');
    await userEvent.click(screen.getByRole('button', { name: 'Delete project' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Delete project' })).toBeEnabled(),
    );
    expect(calls).toEqual([]);
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it('B-DEL-09: who is offered Delete: owners and admins, and an editor on their own project', () => {
    expect(canDeleteProject('owner', 'usr_a', 'usr_b')).toBe(true);
    expect(canDeleteProject('admin', 'usr_a', 'usr_b')).toBe(true);
    expect(canDeleteProject('editor', 'usr_a', 'usr_a')).toBe(true);
    expect(canDeleteProject('editor', 'usr_a', 'usr_b')).toBe(false);
    expect(canDeleteProject('viewer', 'usr_a', 'usr_a')).toBe(false);
  });
});
