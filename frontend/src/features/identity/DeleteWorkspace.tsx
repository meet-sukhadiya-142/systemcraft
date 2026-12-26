import type { Me } from '@systemcraft/domain';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { useDeleteWorkspace, useProjects } from '@/shared/api/queries';
import { Button, Dialog, Input, Spinner } from '@/shared/ui';

// ADM-04 (D-51): the "Danger zone" of /settings/workspace. Only an owner sees the Delete button. The sign-up
// (default) workspace and the Judges workspace cannot be deleted, and say why. The dialog warns that every
// project in the workspace is removed and asks for the workspace's exact name.

/** `retention.deletedWorkspaceDays` (ADM-04), the server's default grace period. */
const DELETED_WORKSPACE_DAYS_UI = 30;

export function DeleteWorkspaceSection({ me }: { me: Me }) {
  const workspace = me.activeWorkspace;
  const [open, setOpen] = useState(false);
  if (workspace.role !== 'owner' || me.session.kind !== 'user' || workspace.kind === 'demo') {
    return null;
  }
  return (
    <section aria-labelledby="danger-zone-title">
      <h2 id="danger-zone-title" className="text-base font-semibold text-danger">
        Danger zone
      </h2>
      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-danger/40 p-4">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">Delete this workspace</div>
          <p className="text-xs text-muted">
            {workspace.isDefault
              ? 'This is your default workspace, created when you signed up. It cannot be deleted.'
              : 'Removes the workspace and every project in it for all members. Only an owner can do this.'}
          </p>
        </div>
        <Button variant="danger" disabled={workspace.isDefault} onClick={() => setOpen(true)}>
          <Trash2 className="size-4" aria-hidden />
          Delete workspace
        </Button>
      </div>
      {!workspace.isDefault && (
        <DeleteWorkspaceDialog
          open={open}
          onOpenChange={setOpen}
          workspaceId={workspace.workspaceId}
          name={workspace.name}
        />
      )}
    </section>
  );
}

function DeleteWorkspaceDialog({
  open,
  onOpenChange,
  workspaceId,
  name,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  name: string;
}) {
  const fieldId = useId();
  const [typed, setTyped] = useState('');
  const remove = useDeleteWorkspace();
  const projects = useProjects();
  const navigate = useNavigate();
  const loaded = projects.data?.pages.flatMap((p) => p.projects).length ?? null;
  const more = Boolean(projects.data?.pages.at(-1)?.next);
  const matches = typed.trim() === name;

  const close = (next: boolean) => {
    if (remove.isPending) return;
    if (!next) {
      setTyped('');
      remove.reset();
    }
    onOpenChange(next);
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!matches) return;
    remove.mutate(
      { workspaceId, confirmName: typed.trim() },
      {
        onSuccess: (me) => {
          toast.success(`“${name}” was deleted`, {
            description: `You are now in ${me.activeWorkspace.name}.`,
          });
          onOpenChange(false);
          void navigate('/', { replace: true });
        },
      },
    );
  };

  const projectLine =
    loaded === null
      ? 'Every project in this workspace'
      : loaded === 0
        ? 'Every project in this workspace (it has none yet)'
        : `All ${loaded}${more ? '+' : ''} project${loaded === 1 && !more ? '' : 's'} in this workspace`;

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={`Delete “${name}”?`}
      description="This cannot be undone from the app."
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <div
          role="note"
          className="flex gap-3 rounded-xl border border-danger/40 bg-danger/10 p-3 text-sm"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
          <ul className="flex flex-col gap-1.5">
            <li>
              <span className="font-medium">{projectLine} will be removed</span>, with their
              versions, results, reports and AI runs.
            </li>
            <li>Every member loses access at once and moves to another of their workspaces.</li>
            <li>Its invitation links stop working and its saved AI keys are destroyed.</li>
            <li>
              The data is kept for {DELETED_WORKSPACE_DAYS_UI} days, then purged; until then only a
              platform administrator could restore it.
            </li>
          </ul>
        </div>
        <div>
          <label htmlFor={fieldId} className="text-sm">
            Type <span className="font-mono font-semibold">{name}</span> to confirm
          </label>
          <Input
            id={fieldId}
            value={typed}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setTyped(event.target.value)}
            disabled={remove.isPending}
            className="mt-1"
          />
        </div>
        {remove.isError && (
          <p role="alert" className="text-sm text-critical">
            {remove.error.message}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => close(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" disabled={!matches || remove.isPending}>
            {remove.isPending ? <Spinner /> : <Trash2 className="size-4" aria-hidden />}
            Delete workspace
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
