import { emailSchema, type Role } from '@systemcraft/domain';
import { Check, Copy, Link2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useCreateInvitation } from '@/shared/api/queries';
import { Button, Input, Select, type SelectOption, Spinner } from '@/shared/ui';
import { ROLE_DESCRIPTION, ROLE_LABEL } from './roles';
import { copyText } from '@/shared/browser';
import { toast } from 'sonner';

const option = (role: Role): SelectOption<Role> => ({
  value: role,
  label: ROLE_LABEL[role],
  description: ROLE_DESCRIPTION[role],
});

/**
 * IAM-07: creates an invitation link (there is no email delivery in this release, so the link is shown once
 * with Copy). An email, when given, limits who can accept; a project, when given, is where the invitee lands.
 */
export function InviteForm({
  workspaceId,
  inviterRole,
  defaultRole = 'editor',
  projectId,
}: {
  workspaceId: string;
  inviterRole: Role;
  defaultRole?: Role;
  projectId?: string;
}) {
  const create = useCreateInvitation();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>(defaultRole);
  const [invalid, setInvalid] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const roles: Role[] =
    inviterRole === 'owner' ? ['admin', 'editor', 'viewer'] : ['editor', 'viewer'];
  const error = invalid
    ? 'Enter a valid email address, or leave it empty.'
    : (create.error?.message ?? null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const address = email.trim();
    if (address && !emailSchema.safeParse(address).success) {
      setInvalid(true);
      return;
    }
    create.mutate(
      {
        workspaceId,
        role,
        ...(address ? { email: address } : {}),
        ...(projectId ? { projectId } : {}),
      },
      {
        onSuccess: ({ url }) => {
          setLink(url);
          setCopied(false);
          setEmail('');
        },
      },
    );
  };

  const copy = async () => {
    if (!link) return;
    // Plain HTTP (the VM) has no Clipboard API: copyText falls back, and says when nothing worked.
    const copied = await copyText(link);
    setCopied(copied);
    if (!copied) toast.message('Copy this link', { description: link });
  };

  return (
    <div>
      <form onSubmit={submit} noValidate>
        <label htmlFor="invite-email" className="mb-1.5 block text-xs font-medium text-muted">
          Email (optional: only this address can accept)
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id="invite-email"
            type="email"
            autoComplete="off"
            placeholder="teammate@company.com"
            value={email}
            invalid={Boolean(error)}
            aria-describedby={error ? 'invite-error' : undefined}
            onChange={(event) => {
              setEmail(event.target.value);
              setInvalid(false);
              if (create.error) create.reset();
            }}
            // ACC-07: grow only along the row; in the stacked mobile layout flex-1 collapsed its height.
            className="min-w-0 sm:flex-1"
          />
          <div className="flex gap-2">
            <Select<Role>
              aria-label="Role"
              value={role}
              onValueChange={setRole}
              options={roles.map(option)}
              className="w-[112px] shrink-0"
            />
            <Button
              type="submit"
              variant="primary"
              disabled={create.isPending}
              className="min-w-[118px]"
            >
              {create.isPending ? (
                <Spinner />
              ) : (
                <>
                  <Link2 className="h-4 w-4" /> Create link
                </>
              )}
            </Button>
          </div>
        </div>
        {error && (
          <p id="invite-error" role="alert" className="mt-1.5 text-xs text-danger">
            {error}
          </p>
        )}
      </form>
      {link && (
        <div className="mt-3 rounded-lg border border-line bg-tile p-3" aria-live="polite">
          <label htmlFor="invite-link" className="mb-1.5 block text-xs font-medium text-muted">
            Send this link to your teammate. It works once and is shown only now.
          </label>
          <div className="flex gap-2">
            <Input
              id="invite-link"
              readOnly
              value={link}
              onFocus={(event) => event.currentTarget.select()}
              className="min-w-0 flex-1 font-mono text-xs"
            />
            <Button
              variant="secondary"
              onClick={() => void copy()}
              aria-label="Copy the invitation link"
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
