import { useState } from 'react';
import { toast } from 'sonner';
import { useDeleteProject, useRestoreProject } from '@/shared/api/queries';
import { Button } from './button';
import { Input } from './input';
import { Dialog } from './overlay';

// Delete a project (D-49). Typing the project's name confirms it, because a project holds a design and its
// whole history. It is a soft delete, so the message that follows offers Undo for the next ten seconds.

export interface DeletableProject {
  projectId: string;
  name: string;
}

export function DeleteProjectDialog({
  project,
  onOpenChange,
  beforeDelete,
  onDeleted,
  onRestored,
}: {
  /** The project to delete; null keeps the dialog closed. */
  project: DeletableProject | null;
  onOpenChange: (open: boolean) => void;
  /** Runs first, for example saving pending edits; a false answer cancels the delete. */
  beforeDelete?: () => Promise<boolean>;
  onDeleted?: (project: DeletableProject) => void;
  onRestored?: (project: DeletableProject) => void;
}) {
  const [typed, setTyped] = useState('');
  const remove = useDeleteProject();
  const restore = useRestoreProject();
  const matches = project !== null && typed.trim() === project.name;

  const close = (open: boolean) => {
    if (!open) setTyped('');
    onOpenChange(open);
  };

  const confirm = async () => {
    if (!project || !matches) return;
    if (beforeDelete && !(await beforeDelete())) {
      toast.error('Could not save your latest edits', {
        description: 'Check your connection, then try again.',
      });
      return;
    }
    remove.mutate(project.projectId, {
      onSuccess: () => {
        const deleted = project;
        close(false);
        onDeleted?.(deleted);
        toast(`Deleted "${deleted.name}"`, {
          duration: 10_000,
          action: {
            label: 'Undo',
            // A promise, not mutate callbacks: this dialog's page has usually been left by the time Undo is clicked.
            onClick: () =>
              void restore.mutateAsync(deleted.projectId).then(
                () => {
                  toast.success(`Restored "${deleted.name}"`);
                  onRestored?.(deleted);
                },
                (error: Error) =>
                  toast.error('Could not restore the project', { description: error.message }),
              ),
          },
        });
      },
      onError: (error) =>
        toast.error('Could not delete the project', { description: error.message }),
    });
  };

  return (
    <Dialog
      open={project !== null}
      onOpenChange={close}
      title="Delete this project?"
      description="It disappears for everyone in the workspace. You can undo for a short while after deleting it."
    >
      {project && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void confirm();
          }}
        >
          <label htmlFor="delete-project-name" className="mb-1.5 block text-sm text-muted">
            Type <span className="font-semibold text-text">{project.name}</span> to confirm
          </label>
          <Input
            id="delete-project-name"
            autoComplete="off"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" disabled={!matches || remove.isPending}>
              Delete project
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
