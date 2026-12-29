import { type Me, sanitiseLabel, WORKSPACE_NAME_MAX } from '@systemcraft/domain';
import { useQueryClient } from '@tanstack/react-query';
import { Check, ChevronsUpDown, Plus, Settings } from 'lucide-react';
import { DropdownMenu as M } from 'radix-ui';
import { type FormEvent, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { keys, useCreateWorkspace, useMe, useSwitchWorkspace } from '@/shared/api/queries';
import { Badge, Button, Dialog, Input, MenuItem, MenuSeparator, Spinner } from '@/shared/ui';
import { ROLE_LABEL } from './roles';

/**
 * IAM-07: the header's workspace switcher. Every project belongs to one workspace; switching changes the
 * projects the app shows (IAM-FR-09). "Create workspace" asks only for a name.
 */
/**
 * ACC-08: the server can move this session to another workspace (an owner deleted the active one), so every
 * page that shows the switcher re-reads the account. When the workspace it showed is gone, a notice says so,
 * and the cached projects (of the old workspace) are dropped.
 */
function useFreshAccount() {
  const client = useQueryClient();
  const { key } = useLocation();
  useEffect(() => {
    const before = client.getQueryData<Me | null>(keys.me)?.activeWorkspace;
    void client.refetchQueries({ queryKey: keys.me }).then(() => {
      const now = client.getQueryData<Me | null>(keys.me);
      if (!before || !now || now.activeWorkspace.workspaceId === before.workspaceId) return;
      if (now.workspaces.some((w) => w.workspaceId === before.workspaceId)) return;
      client.removeQueries({ queryKey: keys.projects });
      void client.invalidateQueries({ queryKey: keys.projects });
      toast.info(`${before.name} is no longer available`, {
        id: 'workspace-gone',
        description: `It was deleted or you were removed. You are now in ${now.activeWorkspace.name}.`,
      });
    });
  }, [client, key]);
}

export function WorkspaceSwitcher() {
  const { data: me } = useMe();
  useFreshAccount();
  const switcher = useSwitchWorkspace();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  if (!me) return null;
  const active = me.activeWorkspace;
  const guest = me.session.kind === 'guest';

  const switchTo = (workspaceId: string, name: string) => {
    if (workspaceId === active.workspaceId) return;
    switcher.mutate(workspaceId, {
      onSuccess: () => {
        toast.success(`Switched to ${name}`);
        void navigate('/');
      },
      onError: (error) => toast.error('Could not switch workspace', { description: error.message }),
    });
  };

  return (
    <>
      <M.Root>
        <M.Trigger
          data-tour="workspace-switcher"
          aria-label={`Workspace ${active.name}, your role ${ROLE_LABEL[active.role]}. Switch workspace`}
          className="flex h-8 max-w-[16rem] min-w-0 items-center gap-2 rounded-lg border border-line bg-surface px-2.5 text-sm outline-none hover:border-line-strong focus-visible:ring-2 focus-visible:ring-accent data-[state=open]:border-accent"
        >
          {switcher.isPending ? <Spinner className="h-3.5 w-3.5" /> : null}
          <span className="min-w-0 truncate font-medium">{active.name}</span>
          <Badge className="hidden sm:inline-flex">{ROLE_LABEL[active.role]}</Badge>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-subtle" aria-hidden />
        </M.Trigger>
        <M.Portal>
          <M.Content
            align="start"
            loop
            sideOffset={6}
            collisionPadding={8}
            className="z-50 w-72 rounded-xl border border-line bg-surface p-1.5 shadow-panel motion-safe:animate-[pop_120ms_ease-out]"
          >
            <M.Label className="px-2 py-1.5 text-[11px] font-medium text-subtle">
              Workspaces
            </M.Label>
            {me.workspaces.map((workspace) => (
              <MenuItem
                key={workspace.workspaceId}
                icon={
                  workspace.workspaceId === active.workspaceId ? (
                    <Check aria-label="Active" />
                  ) : (
                    <span className="h-4 w-4" />
                  )
                }
                hint={ROLE_LABEL[workspace.role]}
                onSelect={() => switchTo(workspace.workspaceId, workspace.name)}
              >
                <span className="truncate" title={workspace.name}>
                  {workspace.name}
                </span>
              </MenuItem>
            ))}
            <MenuSeparator />
            {!guest && (
              <MenuItem icon={<Plus />} onSelect={() => setCreating(true)}>
                Create workspace…
              </MenuItem>
            )}
            <MenuItem icon={<Settings />} onSelect={() => void navigate('/settings/workspace')}>
              Workspace settings
            </MenuItem>
          </M.Content>
        </M.Portal>
      </M.Root>
      <CreateWorkspaceDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}

export function CreateWorkspaceDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const create = useCreateWorkspace();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const clean = sanitiseLabel(name);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!clean) return;
    create.mutate(clean, {
      onSuccess: () => {
        onOpenChange(false);
        setName('');
        toast.success(`Created ${clean}`);
        void navigate('/');
      },
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Create a workspace"
      description="A workspace holds projects and the people who work on them. You will be its owner."
    >
      <form onSubmit={submit} noValidate>
        <label htmlFor="workspace-name" className="mb-1.5 block text-xs font-medium text-muted">
          Workspace name
        </label>
        <Input
          id="workspace-name"
          autoFocus
          value={name}
          invalid={Boolean(create.error)}
          aria-describedby={create.error ? 'workspace-name-error' : undefined}
          onChange={(event) => {
            setName(limitWorkspaceName(event.target.value));
            if (create.error) create.reset();
          }}
          placeholder="e.g. Payments team"
        />
        {create.error && (
          <p id="workspace-name-error" role="alert" className="mt-1.5 text-xs text-danger">
            {create.error.message}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!clean || create.isPending}>
            {create.isPending ? <Spinner /> : 'Create workspace'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * ACC-10: caps a typed workspace name at the limit in code points, as the server counts (an emoji counts once).
 * The browser's maxLength counts UTF-16 units, so it stopped at 40 emoji.
 */
export const limitWorkspaceName = (text: string): string => {
  const points = [...text];
  return points.length <= WORKSPACE_NAME_MAX ? text : points.slice(0, WORKSPACE_NAME_MAX).join('');
};
