import { ArrowRight, LogIn, MailWarning, UserPlus } from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import { isApiError } from '@/shared/api/client';
import { useAcceptInvitation, useInvitationPreview, useMe } from '@/shared/api/queries';
import { timeUntil } from '@/shared/format';
import { Badge, Button, EmptyState, Logo, Spinner } from '@/shared/ui';
import { ROLE_DESCRIPTION, ROLE_LABEL } from './roles';

/**
 * IAM-07 `/invite/:token`: who invites you, to which workspace and with which role; then sign up or sign in,
 * and accept. Public, so a new teammate can open it before having an account.
 */
export function InvitePage() {
  const { token = '' } = useParams();
  const me = useMe();
  const preview = useInvitationPreview(token);
  const accept = useAcceptInvitation();
  const navigate = useNavigate();
  const here = `/invite/${token}`;

  if (preview.isPending || me.isPending) {
    return (
      <div className="flex h-full items-center justify-center text-muted" role="status">
        <Spinner className="mr-2" /> Loading the invitation…
      </div>
    );
  }
  if (preview.isError) {
    const invalid =
      isApiError(preview.error, 'E_INVITE_INVALID') || isApiError(preview.error, 'E_NOT_FOUND');
    return (
      <EmptyState
        icon={<MailWarning className="h-6 w-6" />}
        title={invalid ? 'This invitation is not valid' : 'Could not load the invitation'}
        className="h-full"
        action={
          <Button variant="secondary" onClick={() => void navigate('/')}>
            Go to SystemCraft
          </Button>
        }
      >
        {invalid
          ? 'It may have expired, been revoked or already been used. Ask the person who invited you for a new link.'
          : preview.error.message}
      </EmptyState>
    );
  }

  const invitation = preview.data;
  const account = me.data;
  const wrongEmail =
    account && invitation.email !== null && invitation.email !== account.user.email.toLowerCase();
  // ACC-01: a member keeps their role; opening the link only switches to the workspace and leaves it unused.
  const membership = account?.workspaces.find((w) => w.workspaceId === invitation.workspaceId);

  return (
    <div className="flex min-h-full items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 shadow-panel">
        <Logo />
        <h1 className="mt-6 text-xl font-semibold tracking-tight">
          Join {invitation.workspaceName}
        </h1>
        <p className="mt-2 text-sm text-muted">
          {invitation.inviterName} invited you to the workspace{' '}
          <span className="font-medium text-text">{invitation.workspaceName}</span>
          {invitation.projectName ? (
            <>
              {' '}
              to work on <span className="font-medium text-text">{invitation.projectName}</span>
            </>
          ) : null}
          .
        </p>
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted">Role</dt>
          <dd>
            <Badge tone="accent">{ROLE_LABEL[invitation.role]}</Badge>{' '}
            <span className="text-xs text-muted">{ROLE_DESCRIPTION[invitation.role]}</span>
          </dd>
          {invitation.email && (
            <>
              <dt className="text-muted">For</dt>
              <dd className="truncate" title={invitation.email}>
                {invitation.email}
              </dd>
            </>
          )}
          <dt className="text-muted">Expires</dt>
          <dd>{timeUntil(invitation.expiresAt)}</dd>
        </dl>

        {accept.error && (
          <p role="alert" className="mt-4 text-sm text-danger">
            {accept.error.message}
          </p>
        )}
        {account?.session.kind === 'guest' ? (
          <p role="alert" className="mt-6 text-sm text-muted">
            Judge access cannot accept invitations. Sign out, then sign up or sign in with your own
            account.
          </p>
        ) : account ? (
          <div className="mt-6 space-y-3">
            {membership && (
              <p role="status" className="text-sm text-muted">
                You are already {membership.role === 'viewer' ? 'a' : 'an'}{' '}
                <span className="font-medium text-text">
                  {ROLE_LABEL[membership.role].toLowerCase()}
                </span>{' '}
                in {invitation.workspaceName}. This link does not change your role; ask an owner or
                admin if you need a different one.
              </p>
            )}
            {wrongEmail && (
              <p role="alert" className="text-sm text-warning">
                This invitation is for {invitation.email}, but you are signed in as{' '}
                {account.user.email}.
              </p>
            )}
            <Button
              variant="primary"
              size="lg"
              className="w-full"
              disabled={accept.isPending || Boolean(wrongEmail)}
              onClick={() =>
                accept.mutate(token, {
                  onSuccess: ({ projectId }) =>
                    void navigate(projectId ? `/p/${projectId}` : '/', { replace: true }),
                })
              }
            >
              {accept.isPending ? (
                <Spinner />
              ) : (
                <>
                  {membership ? `Open ${invitation.workspaceName}` : 'Accept and open'}{' '}
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </Button>
          </div>
        ) : (
          <div className="mt-6 grid gap-2">
            <Button
              variant="primary"
              size="lg"
              onClick={() =>
                void navigate(`/signup?invite=${encodeURIComponent(token)}`, {
                  state: { from: here },
                })
              }
            >
              <UserPlus className="h-4 w-4" /> Create an account
            </Button>
            <Button
              variant="secondary"
              size="lg"
              onClick={() => void navigate('/signin', { state: { from: here } })}
            >
              <LogIn className="h-4 w-4" /> I have an account — sign in
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
