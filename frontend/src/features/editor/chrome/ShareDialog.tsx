import type { Role } from '@systemcraft/domain';
import { Settings, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { canManage, InviteForm, ROLE_LABEL } from '@/features/identity';
import { useMe, useWorkspaceMembers, useWorkspaceSettings } from '@/shared/api/queries';
import { Avatar, Badge, Button, Dialog, Skeleton, Tooltip } from '@/shared/ui';

/**
 * The header's Share button (IAM-02, IAM-07). A project belongs to its workspace, so everyone in the
 * workspace can open it; sharing means inviting someone to the workspace with a link that opens this project.
 * Owners and admins create the link; everyone sees who has access.
 */
export function ShareButton({
  projectId,
  name,
  role,
}: {
  projectId: string;
  name: string;
  role: Role;
}) {
  const [open, setOpen] = useState(false);
  const { data: me } = useMe();
  const manager = canManage(role) && me?.session.kind === 'user';
  const workspaceName = me?.activeWorkspace.name ?? 'this workspace';
  return (
    <>
      <Tooltip content={manager ? 'Invite people to this project' : 'People with access'}>
        <Button
          variant="secondary"
          size="sm"
          data-tour="share"
          aria-label="Share"
          onClick={() => setOpen(true)}
          className="h-8"
        >
          <Users className="h-3.5 w-3.5" />
          <span className="hidden md:inline">Share</span>
        </Button>
      </Tooltip>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={`Share “${name}”`}
        description={`Everyone in ${workspaceName} can open this project.${manager ? ' Invite a teammate to the workspace; the link opens this project.' : ''}`}
        className="w-[min(94vw,540px)]"
      >
        {open && me && (
          <ShareBody
            projectId={projectId}
            workspaceId={me.activeWorkspace.workspaceId}
            role={role}
            manager={manager}
          />
        )}
      </Dialog>
    </>
  );
}

function ShareBody({
  projectId,
  workspaceId,
  role,
  manager,
}: {
  projectId: string;
  workspaceId: string;
  role: Role;
  manager: boolean;
}) {
  const { data: me } = useMe();
  const members = useWorkspaceMembers(workspaceId);
  const settings = useWorkspaceSettings(workspaceId, manager);
  const preset = settings.data?.values['workspace.defaultInviteRole'];

  return (
    <div>
      {manager &&
        (settings.isPending ? (
          <Skeleton className="h-10" />
        ) : (
          <InviteForm
            workspaceId={workspaceId}
            inviterRole={role}
            defaultRole={preset === 'viewer' ? 'viewer' : 'editor'}
            projectId={projectId}
          />
        ))}
      <h3 className="mt-5 mb-2 text-xs font-medium text-muted">People with access</h3>
      {members.isPending ? (
        <div className="space-y-2">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : members.isError ? (
        <div className="flex items-center justify-between rounded-lg border border-line p-3 text-sm text-muted">
          Could not load the people with access.
          <Button size="sm" onClick={() => void members.refetch()}>
            Retry
          </Button>
        </div>
      ) : (
        <ul className="-mx-1 max-h-72 space-y-0.5 overflow-y-auto">
          {members.data.members.map((member) => {
            const name = `${member.firstName} ${member.lastName}`;
            return (
              <li key={member.userId} className="flex items-center gap-3 rounded-lg px-1 py-2">
                <Avatar first={member.firstName} last={member.lastName} seed={member.userId} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium" title={name}>
                    {name}
                    {member.userId === me?.user.userId && (
                      <span className="font-normal text-muted"> (you)</span>
                    )}
                  </div>
                  <div className="truncate text-xs text-muted" title={member.email}>
                    {member.email}
                  </div>
                </div>
                <Badge>{ROLE_LABEL[member.role]}</Badge>
              </li>
            );
          })}
        </ul>
      )}
      <div className="mt-3 flex items-center justify-between gap-3 text-xs text-muted">
        <span>
          {manager
            ? 'Change roles or remove people in the workspace settings.'
            : 'Ask an owner or admin of the workspace to invite people.'}
        </span>
        <Button asChild variant="ghost" size="sm">
          <Link to="/settings/workspace">
            <Settings className="h-3.5 w-3.5" /> Workspace settings
          </Link>
        </Button>
      </div>
    </div>
  );
}
