import {
  AI_EFFORTS,
  type AiEffort,
  type AuditEvent,
  clampEffort,
  type Invitation,
  type Me,
  type Role,
  sanitiseLabel,
  type WorkspaceMember,
} from '@systemcraft/domain';
import { EFFORT_LEVELS, effortBlockedReason, effortLevel, effortOf } from '@/features/ai';
import { LogOut, MonitorSmartphone, ShieldCheck, Trash2, UserX } from 'lucide-react';
import { type FormEvent, type ReactNode, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import {
  keys,
  useAudit,
  useInvitations,
  useMe,
  useRemoveWorkspaceMember,
  useRenameWorkspace,
  useRevokeInvitation,
  useRevokeSession,
  useSessions,
  useUpdateWorkspaceMember,
  useUpdateWorkspaceSettings,
  useWorkspaceMembers,
  useWorkspaceSettings,
} from '@/shared/api/queries';
import { relativeTime, timeUntil } from '@/shared/format';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  EnvBadge,
  Input,
  Logo,
  Select,
  type SelectOption,
  Skeleton,
  Spinner,
  Tooltip,
  UserMenu,
} from '@/shared/ui';
import { AiProviderSection } from './AiProviderSection';
import { DeleteWorkspaceSection } from './DeleteWorkspace';
import { InviteForm } from './InviteForm';
import { canManage, ROLE_DESCRIPTION, ROLE_LABEL } from './roles';
import { limitWorkspaceName, WorkspaceSwitcher } from './WorkspaceSwitcher';

const roleOption = (role: Role): SelectOption<Role> => ({
  value: role,
  label: ROLE_LABEL[role],
  description: ROLE_DESCRIPTION[role],
});

/**
 * IAM-07 `/settings/workspace`: the active workspace's name, its AI provider key (D-50), members with roles,
 * invitation links with Copy and revoke, the default invitation role (module 07), the audit trail and the
 * caller's sessions.
 */
export function WorkspaceSettingsPage() {
  const { data: me } = useMe();
  if (!me) return null;
  const workspace = me.activeWorkspace;
  const manager = canManage(workspace.role) && me.session.kind === 'user';

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-20 border-b border-line bg-page/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4 sm:px-6">
          <Logo compact />
          <WorkspaceSwitcher />
          <div className="flex-1" />
          <EnvBadge />
          <UserMenu />
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-10 px-4 py-8 sm:px-6">
        <div>
          <Link to="/" className="text-sm text-muted underline-offset-4 hover:underline">
            ← All projects
          </Link>
          <WorkspaceName me={me} manager={manager} />
          <p className="mt-1 text-sm text-muted">
            Your role: <span className="font-medium text-text">{ROLE_LABEL[workspace.role]}</span> —{' '}
            {ROLE_DESCRIPTION[workspace.role]}.
            {workspace.kind === 'demo' && ' This is the shared Judges workspace.'}
          </p>
        </div>
        <AiProviderSection workspaceId={workspace.workspaceId} />
        <Members me={me} manager={manager} />
        {manager && <Invitations me={me} />}
        <Settings workspaceId={workspace.workspaceId} manager={manager} />
        {manager && <Activity workspaceId={workspace.workspaceId} />}
        {me.session.kind === 'user' && <Sessions />}
        <DeleteWorkspaceSection me={me} />
      </main>
    </div>
  );
}

function Section({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="text-base font-semibold">
        {title}
      </h2>
      {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function WorkspaceName({ me, manager }: { me: Me; manager: boolean }) {
  const rename = useRenameWorkspace();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(me.activeWorkspace.name);
  const clean = sanitiseLabel(name);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!clean) return;
    rename.mutate(
      { workspaceId: me.activeWorkspace.workspaceId, name: clean },
      {
        onSuccess: () => {
          setEditing(false);
          toast.success('Workspace renamed');
        },
      },
    );
  };

  if (!editing) {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{me.activeWorkspace.name}</h1>
        {manager && (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            Rename
          </Button>
        )}
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="mt-3 flex flex-wrap items-center gap-2" noValidate>
      <label htmlFor="rename-workspace" className="sr-only">
        Workspace name
      </label>
      <Input
        id="rename-workspace"
        autoFocus
        value={name}
        onChange={(event) => setName(limitWorkspaceName(event.target.value))}
        className="w-72"
      />
      <Button type="submit" variant="primary" disabled={!clean || rename.isPending}>
        {rename.isPending ? <Spinner /> : 'Save'}
      </Button>
      <Button variant="ghost" onClick={() => setEditing(false)}>
        Cancel
      </Button>
      {rename.error && (
        <p role="alert" className="w-full text-xs text-danger">
          {rename.error.message}
        </p>
      )}
    </form>
  );
}

function Members({ me, manager }: { me: Me; manager: boolean }) {
  const workspaceId = me.activeWorkspace.workspaceId;
  const members = useWorkspaceMembers(workspaceId);
  return (
    <Section
      id="members"
      title="Members"
      description="Everyone here can open every project in this workspace; editors change them, viewers read them."
    >
      {members.isPending ? (
        <div className="space-y-2">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : members.isError ? (
        <EmptyState
          title="Could not load the members"
          className="rounded-xl border border-line"
          action={<Button onClick={() => void members.refetch()}>Retry</Button>}
        >
          {members.error.message}
        </EmptyState>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {members.data.members.map((member) => (
            <MemberRow
              key={member.userId}
              me={me}
              member={member}
              manager={manager}
              owners={members.data.members.filter((m) => m.role === 'owner').length}
            />
          ))}
        </ul>
      )}
    </Section>
  );
}

function MemberRow({
  me,
  member,
  manager,
  owners,
}: {
  me: Me;
  member: WorkspaceMember;
  manager: boolean;
  owners: number;
}) {
  const workspaceId = me.activeWorkspace.workspaceId;
  const update = useUpdateWorkspaceMember();
  const remove = useRemoveWorkspaceMember();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const self = member.userId === me.user.userId;
  const name = `${member.firstName} ${member.lastName}`;
  const busy = update.isPending || remove.isPending;
  const lastOwner = member.role === 'owner' && owners === 1;
  const roles: Role[] =
    me.activeWorkspace.role === 'owner'
      ? ['owner', 'admin', 'editor', 'viewer']
      : ['admin', 'editor', 'viewer'];
  const canEdit =
    manager && !self && (me.activeWorkspace.role === 'owner' || member.role !== 'owner');

  const changeRole = (role: Role) =>
    update.mutate(
      { workspaceId, userId: member.userId, role },
      {
        onSuccess: () => toast.success(`${name} is now ${ROLE_LABEL[role].toLowerCase()}`),
        onError: (error) =>
          toast.error('Could not change the role', { description: error.message }),
      },
    );
  const removeMember = () =>
    remove.mutate(
      { workspaceId, userId: member.userId },
      {
        onSuccess: async () => {
          if (self) {
            // ACC-02: still signed in, now in another workspace: load it before leaving this page.
            await client.refetchQueries({ queryKey: keys.me });
            client.removeQueries({ queryKey: keys.projects });
            toast.success('You left the workspace');
            void navigate('/', { replace: true });
          } else toast.success(`Removed ${name}`);
        },
        onError: (error) =>
          toast.error(self ? 'Could not leave the workspace' : 'Could not remove the member', {
            description: error.message,
          }),
      },
    );

  return (
    <li className="flex flex-wrap items-center gap-3 px-3 py-2.5">
      <Avatar first={member.firstName} last={member.lastName} seed={member.userId} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium" title={name}>
          {name}
          {self && <span className="font-normal text-muted"> (you)</span>}
        </div>
        <div className="truncate text-xs text-muted" title={member.email}>
          {member.email} · joined {relativeTime(member.joinedAt)}
        </div>
      </div>
      {busy && <Spinner className="h-3.5 w-3.5 text-muted" />}
      {canEdit && confirm ? (
        // ACC-03: removal ends the member's sessions at once, so it is confirmed like Leave.
        <>
          <span className="text-xs text-muted">Remove {member.firstName}?</span>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirm(false)}>
            Cancel
          </Button>
          <Button variant="danger" size="sm" disabled={busy} onClick={removeMember} autoFocus>
            <UserX className="h-3.5 w-3.5" /> Remove
          </Button>
        </>
      ) : canEdit ? (
        <>
          <Select<Role>
            aria-label={`Role for ${name}`}
            size="sm"
            value={member.role}
            disabled={busy}
            onValueChange={changeRole}
            options={roles.map(roleOption)}
            className="w-[104px]"
          />
          <Tooltip content={`Remove ${name}`}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove ${name}`}
              disabled={busy}
              onClick={() => setConfirm(true)}
            >
              <UserX className="h-4 w-4" />
            </Button>
          </Tooltip>
        </>
      ) : (
        <Badge>{ROLE_LABEL[member.role]}</Badge>
      )}
      {self &&
        me.session.kind === 'user' &&
        !lastOwner &&
        (confirm ? (
          <>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" disabled={busy} onClick={removeMember} autoFocus>
              <LogOut className="h-3.5 w-3.5" /> Leave workspace
            </Button>
          </>
        ) : (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirm(true)}>
            <LogOut className="h-3.5 w-3.5" /> Leave
          </Button>
        ))}
    </li>
  );
}

const STATUS_TONE: Record<Invitation['status'], 'neutral' | 'accent'> = {
  pending: 'accent',
  accepted: 'neutral',
  revoked: 'neutral',
  expired: 'neutral',
};

function Invitations({ me }: { me: Me }) {
  const workspaceId = me.activeWorkspace.workspaceId;
  const invitations = useInvitations(workspaceId);
  const revoke = useRevokeInvitation();
  const settings = useWorkspaceSettings(workspaceId);
  const defaultRole = settings.data?.values['workspace.defaultInviteRole'];
  const initialRole: Role = defaultRole === 'viewer' ? 'viewer' : 'editor';

  return (
    <Section
      id="invitations"
      title="Invitations"
      description="Create a link and send it to a teammate yourself. Links expire after 7 days and work once."
    >
      {settings.isPending ? (
        <Skeleton className="h-10" />
      ) : (
        <InviteForm
          workspaceId={workspaceId}
          inviterRole={me.activeWorkspace.role}
          defaultRole={initialRole}
        />
      )}
      <div className="mt-4">
        {invitations.isPending ? (
          <Skeleton className="h-12" />
        ) : invitations.isError ? (
          <p className="text-sm text-danger">Could not load the invitations.</p>
        ) : invitations.data.invitations.length === 0 ? (
          <p className="text-sm text-muted">No invitations yet.</p>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {invitations.data.invitations.map((invitation) => (
              <li
                key={invitation.invitationId}
                className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">
                    {invitation.email ?? 'Anyone with the link'}
                  </div>
                  <div className="text-xs text-muted">
                    {ROLE_LABEL[invitation.role]} · created {relativeTime(invitation.createdAt)}
                    {invitation.status === 'pending' &&
                      ` · expires ${timeUntil(invitation.expiresAt)}`}
                    {invitation.projectId && ' · opens a project'}
                  </div>
                </div>
                <Badge tone={STATUS_TONE[invitation.status]}>{invitation.status}</Badge>
                {invitation.status === 'pending' && (
                  <Tooltip content="Revoke the link">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Revoke the invitation for ${invitation.email ?? 'anyone with the link'}`}
                      disabled={revoke.isPending}
                      onClick={() =>
                        revoke.mutate(
                          { workspaceId, invitationId: invitation.invitationId },
                          {
                            onSuccess: () => toast.success('Invitation revoked'),
                            onError: (error) =>
                              toast.error('Could not revoke the invitation', {
                                description: error.message,
                              }),
                          },
                        )
                      }
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </Tooltip>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Section>
  );
}

function Settings({ workspaceId, manager }: { workspaceId: string; manager: boolean }) {
  const settings = useWorkspaceSettings(workspaceId);
  const update = useUpdateWorkspaceSettings();
  const value = settings.data?.values['workspace.defaultInviteRole'];
  const current: Role = value === 'viewer' ? 'viewer' : 'editor';
  const effortValue = effortOf(settings.data?.values['ai.effort']);
  const maxEffort = effortOf(settings.data?.values['ai.maxEffort'], 'advanced');
  const effortOptions: SelectOption<AiEffort>[] = EFFORT_LEVELS.map((level) => {
    const blocked = effortBlockedReason(level.value, { maxEffort, available: AI_EFFORTS });
    return {
      value: level.value,
      label: level.recommended ? `${level.label} · Recommended` : level.label,
      hint: level.cost,
      description: blocked ? `${blocked}. ${level.description}` : level.description,
      disabled: Boolean(blocked),
    };
  });
  // A default stored before the platform cap dropped stays stored; jobs run at the cap meanwhile.
  const cappedTo = clampEffort(effortValue, maxEffort);
  const saveSetting = (key: string, patchValue: unknown) =>
    update.mutate(
      { workspaceId, patch: { [key]: patchValue } },
      {
        onSuccess: () => toast.success('Setting saved'),
        onError: (error) =>
          toast.error('Could not save the setting', { description: error.message }),
      },
    );
  return (
    <Section
      id="workspace-settings"
      title="Settings"
      description="Workspace settings apply to new actions; a change is recorded in the activity log."
    >
      {settings.isPending ? (
        <Skeleton className="h-10" />
      ) : settings.isError ? (
        <p className="text-sm text-danger">Could not load the settings.</p>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line p-3">
            <div className="min-w-0 flex-1">
              <label htmlFor="default-invite-role" className="text-sm font-medium">
                Default role for new invitations
              </label>
              <p className="text-xs text-muted">
                Pre-selected when someone creates an invitation link
                {settings.data.source['workspace.defaultInviteRole'] === 'workspace'
                  ? ' (set for this workspace)'
                  : ' (default)'}
                .
              </p>
            </div>
            <Select<Role>
              id="default-invite-role"
              aria-label="Default role for new invitations"
              value={current}
              disabled={!manager || update.isPending}
              onValueChange={(role) => saveSetting('workspace.defaultInviteRole', role)}
              options={[roleOption('editor'), roleOption('viewer')]}
              className="w-[120px]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line p-3">
            <div className="min-w-0 flex-1">
              <label htmlFor="default-ai-effort" className="text-sm font-medium">
                Default AI effort
              </label>
              <p className="text-xs text-muted">
                The effort new AI jobs in this workspace start with
                {settings.data.source['ai.effort'] === 'workspace'
                  ? ' (set for this workspace)'
                  : ' (default)'}
                . Levels above the platform cap cannot be chosen.
              </p>
              {cappedTo !== effortValue && (
                <p role="status" className="mt-1 text-xs text-warning">
                  Above the platform cap: new jobs run at {effortLevel(cappedTo).label} until an
                  administrator raises it.
                </p>
              )}
            </div>
            <Select<AiEffort>
              id="default-ai-effort"
              aria-label="Default AI effort"
              value={effortValue}
              disabled={!manager || update.isPending}
              onValueChange={(effort) => saveSetting('ai.effort', effort)}
              options={effortOptions}
              className="w-[240px] max-w-full"
            />
          </div>
        </div>
      )}
    </Section>
  );
}

const ACTION_LABEL: Record<string, string> = {
  'workspace.created': 'created the workspace',
  'workspace.renamed': 'renamed the workspace',
  'member.role_changed': 'changed a role',
  'member.removed': 'removed a member',
  'member.left': 'left the workspace',
  'invitation.created': 'created an invitation',
  'invitation.revoked': 'revoked an invitation',
  'invitation.accepted': 'accepted an invitation',
  'settings.changed': 'changed a setting',
  'project.restored': 'restored a version',
  'project.deleted': 'deleted a project',
  'project.undeleted': 'restored a deleted project',
  'requirement.changed': 'changed a requirement',
  'job.applied': 'applied an AI result',
  'workspace.deleted': 'deleted the workspace',
  'ai_provider.key_saved': 'saved an AI provider key',
  'ai_provider.key_checked': 'tested an AI provider key',
  'ai_provider.key_removed': 'removed an AI provider key',
  'ai_provider.activated': 'changed the AI provider',
};

const describe = (event: AuditEvent) => ACTION_LABEL[event.action] ?? event.action;

function Activity({ workspaceId }: { workspaceId: string }) {
  const audit = useAudit(workspaceId);
  return (
    <Section
      id="activity"
      title="Activity"
      description="Who changed membership, settings and applied results."
    >
      {audit.isPending ? (
        <Skeleton className="h-24" />
      ) : audit.isError ? (
        <p className="text-sm text-danger">Could not load the activity.</p>
      ) : audit.data.events.length === 0 ? (
        <p className="text-sm text-muted">Nothing yet.</p>
      ) : (
        <ol className="divide-y divide-line rounded-xl border border-line text-sm">
          {audit.data.events.map((event) => (
            <li key={event.auditId} className="flex flex-wrap items-baseline gap-x-2 px-3 py-2">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 self-center text-subtle" aria-hidden />
              <span className="font-medium">{event.actorName ?? 'Someone'}</span>
              <span className="text-muted">{describe(event)}</span>
              <time className="ml-auto text-xs text-subtle" dateTime={event.at}>
                {relativeTime(event.at)}
              </time>
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}

function Sessions() {
  const sessions = useSessions();
  const revoke = useRevokeSession();
  return (
    <Section
      id="sessions"
      title="Your sessions"
      description="Where you are signed in. Sign out anywhere you no longer use."
    >
      {sessions.isPending ? (
        <Skeleton className="h-12" />
      ) : sessions.isError ? (
        <p className="text-sm text-danger">Could not load your sessions.</p>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line text-sm">
          {sessions.data.sessions.map((session) => (
            <li key={session.sessionId} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
              <MonitorSmartphone className="h-4 w-4 text-subtle" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="font-medium">
                  {session.current ? 'This session' : 'Another session'}
                </div>
                <div className="text-xs text-muted">
                  Signed in {relativeTime(session.createdAt)} · expires{' '}
                  {timeUntil(session.expiresAt)}
                </div>
              </div>
              {session.current ? (
                <Badge tone="accent">Current</Badge>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={revoke.isPending}
                  onClick={() =>
                    revoke.mutate(session.sessionId, {
                      onSuccess: () => toast.success('Signed out of that session'),
                      onError: (error) =>
                        toast.error('Could not sign it out', { description: error.message }),
                    })
                  }
                >
                  Sign out
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
