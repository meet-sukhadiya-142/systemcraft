import { ArrowRightLeft } from 'lucide-react';
import { toast } from 'sonner';
import { isApiError } from '@/shared/api/client';
import { useSwitchWorkspace } from '@/shared/api/queries';
import { Button, Spinner } from '@/shared/ui';

/** IAM-FR-17: the other workspace of the caller's that holds a project, from the 404's details. */
export function workspaceOfMissing(
  error: unknown,
): { workspaceId: string; workspaceName: string } | null {
  if (!isApiError(error, 'E_NOT_FOUND')) return null;
  const detail = error.details.find((d) => typeof d.workspaceId === 'string');
  if (!detail || typeof detail.workspaceId !== 'string') return null;
  return {
    workspaceId: detail.workspaceId,
    workspaceName:
      typeof detail.workspaceName === 'string' ? detail.workspaceName : 'another workspace',
  };
}

/** Offers to switch when a link opens a project of another workspace the user belongs to. */
export function SwitchWorkspaceOffer({
  workspaceId,
  workspaceName,
  onSwitched,
}: {
  workspaceId: string;
  workspaceName: string;
  onSwitched: () => void;
}) {
  const switcher = useSwitchWorkspace();
  return (
    <Button
      variant="primary"
      disabled={switcher.isPending}
      onClick={() =>
        switcher.mutate(workspaceId, {
          onSuccess: () => {
            toast.success(`Switched to ${workspaceName}`);
            onSwitched();
          },
          onError: (error) =>
            toast.error('Could not switch workspace', { description: error.message }),
        })
      }
    >
      {switcher.isPending ? <Spinner /> : <ArrowRightLeft className="h-4 w-4" />}
      Switch to {workspaceName}
    </Button>
  );
}
