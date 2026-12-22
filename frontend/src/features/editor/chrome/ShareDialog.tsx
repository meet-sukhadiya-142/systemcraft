import {
  type ProjectMember,
  type ProjectRole,
  type ShareRole,
  emailSchema,
} from '@systemcraft/domain';
import { LogOut, UserPlus, UserX, Users } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import {
  useAddMember,
  useMe,
  useMembers,
  useRemoveMember,
  useUpdateMember,
} from '@/shared/api/queries';
import {
  Avatar,
  Button,
  Dialog,
  Input,
  Select,
  type SelectOption,
  Skeleton,
  Spinner,
  Tooltip,
} from '@/shared/ui';

const ROLE_LABEL: Record<ProjectRole, string> = {
  owner: 'Owner',
  editor: 'Can edit',
  viewer: 'Can view',
};

const ROLE_OPTIONS: SelectOption<ShareRole>[] = [
  { value: 'editor', label: 'Can edit', description: 'Change the design and its workload' },
  { value: 'viewer', label: 'Can view', description: 'Open and inspect, read only' },
];

/** The header's Share button and its dialog: owners invite and manage people, others see who has access. */
export function ShareButton({
  projectId,
  name,
  role,
}: {
  projectId: string;
  name: string;
  role: ProjectRole;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Tooltip content={role === 'owner' ? 'Share this project' : 'People with access'}>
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
        description={
          role === 'owner'
            ? 'Invite teammates by the email they signed up with.'
            : 'The people who can open this project.'
        }
        className="w-[min(94vw,520px)]"
      >
        {open && <ShareBody projectId={projectId} role={role} onLeft={() => setOpen(false)} />}
      </Dialog>
    </>
  );
}

function ShareBody({
  projectId,
  role,
  onLeft,
}: {
  projectId: string;
  role: ProjectRole;
  onLeft: () => void;
}) {
  const { data: me } = useMe();
  const members = useMembers(projectId);
  const isOwner = role === 'owner';

  return (
    <div>
      {isOwner && <InviteForm projectId={projectId} />}
      <h3 className="mt-5 mb-2 text-xs font-medium tracking-wide text-subtle uppercase">
        People with access
      </h3>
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
          {members.data.members.map((member) => (
            <MemberRow
              key={member.userId}
              projectId={projectId}
              member={member}
              isSelf={member.userId === me?.user.userId}
              canManage={isOwner}
              onLeft={onLeft}
            />
          ))}
        </ul>
      )}
      {isOwner && members.data?.members.length === 1 && (
        <p className="mt-3 text-xs text-muted">
          Only you can open this project. Editors can change the design; viewers can explore it and
          see every result.
        </p>
      )}
    </div>
  );
}

function InviteForm({ projectId }: { projectId: string }) {
  const add = useAddMember();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<ShareRole>('editor');
  const [invalid, setInvalid] = useState(false);
  const error = invalid ? 'Enter a valid email address.' : (add.error?.message ?? null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const address = email.trim();
    if (!address) return;
    if (!emailSchema.safeParse(address).success) {
      setInvalid(true);
      return;
    }
    add.mutate(
      { projectId, email: address, role },
      {
        onSuccess: () => {
          toast.success(`Shared with ${address}`);
          setEmail('');
        },
      },
    );
  };

  return (
    <form onSubmit={submit} noValidate>
      <label htmlFor="share-email" className="sr-only">
        Email address
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id="share-email"
          type="email"
          autoFocus
          autoComplete="off"
          placeholder="teammate@company.com"
          value={email}
          invalid={Boolean(error)}
          aria-describedby={error ? 'share-error' : undefined}
          onChange={(e) => {
            setEmail(e.target.value);
            setInvalid(false);
            if (add.error) add.reset();
          }}
          className="min-w-0 flex-1"
        />
        <div className="flex gap-2">
          <Select<ShareRole>
            aria-label="Role"
            value={role}
            onValueChange={setRole}
            options={ROLE_OPTIONS}
            className="w-[112px] shrink-0"
          />
          <Button
            type="submit"
            variant="primary"
            disabled={!email.trim() || add.isPending}
            className="min-w-[84px]"
          >
            {add.isPending ? (
              <Spinner />
            ) : (
              <>
                <UserPlus className="h-4 w-4" /> Invite
              </>
            )}
          </Button>
        </div>
      </div>
      {error && (
        <p id="share-error" role="alert" className="mt-1.5 text-xs text-danger">
          {error}
        </p>
      )}
    </form>
  );
}

function MemberRow({
  projectId,
  member,
  isSelf,
  canManage,
  onLeft,
}: {
  projectId: string;
  member: ProjectMember;
  isSelf: boolean;
  canManage: boolean;
  onLeft: () => void;
}) {
  const update = useUpdateMember();
  const remove = useRemoveMember();
  const navigate = useNavigate();
  const name = `${member.firstName} ${member.lastName}`;
  const busy = update.isPending || remove.isPending;
  const [confirmLeave, setConfirmLeave] = useState(false);

  const changeRole = (role: ShareRole) =>
    update.mutate(
      { projectId, userId: member.userId, role },
      {
        onSuccess: () =>
          toast.success(`${name} ${role === 'editor' ? 'can now edit' : 'can now view'}`),
        onError: (error) =>
          toast.error('Could not change the role', { description: error.message }),
      },
    );

  const removeMember = () =>
    remove.mutate(
      { projectId, userId: member.userId },
      {
        onSuccess: () => {
          if (isSelf) {
            onLeft();
            toast.success('You left the project');
            void navigate('/', { replace: true });
          } else toast.success(`Removed ${name}`);
        },
        onError: (error) =>
          toast.error(isSelf ? 'Could not leave the project' : 'Could not remove access', {
            description: error.message,
          }),
      },
    );

  return (
    <li className="flex items-center gap-3 rounded-lg px-1 py-2">
      <Avatar first={member.firstName} last={member.lastName} seed={member.userId} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium" title={name}>
          {name}
          {isSelf && <span className="font-normal text-muted"> (you)</span>}
        </div>
        <div className="truncate text-xs text-muted" title={member.email}>
          {member.email}
        </div>
      </div>
      {busy && <Spinner className="h-3.5 w-3.5 text-muted" />}
      {member.role === 'owner' ? (
        <span className="px-2 text-xs font-medium text-muted">Owner</span>
      ) : canManage ? (
        <>
          <Select<ShareRole>
            aria-label={`Role for ${name}`}
            size="sm"
            value={member.role}
            disabled={busy}
            onValueChange={changeRole}
            options={ROLE_OPTIONS}
            className="w-[104px]"
          />
          <Tooltip content={`Remove ${name}`}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove ${name}`}
              disabled={busy}
              onClick={removeMember}
            >
              <UserX className="h-4 w-4" />
            </Button>
          </Tooltip>
        </>
      ) : isSelf && confirmLeave ? (
        <>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirmLeave(false)}>
            Cancel
          </Button>
          <Button variant="danger" size="sm" disabled={busy} onClick={removeMember} autoFocus>
            <LogOut className="h-3.5 w-3.5" /> Leave project
          </Button>
        </>
      ) : isSelf ? (
        <>
          <span className="px-1 text-xs text-muted">{ROLE_LABEL[member.role]}</span>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirmLeave(true)}>
            <LogOut className="h-3.5 w-3.5" /> Leave
          </Button>
        </>
      ) : (
        <span className="px-2 text-xs text-muted">{ROLE_LABEL[member.role]}</span>
      )}
    </li>
  );
}
