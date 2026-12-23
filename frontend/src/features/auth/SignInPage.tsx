import { ArrowRight } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { useJudgeSession, useMe, useMeta, useSignIn } from '@/shared/api/queries';
import { Button, Input, Spinner } from '@/shared/ui';
import { AuthLayout, Field, PasswordInput } from './AuthLayout';
import { FormAlert } from './FormAlert';
import { serverErrors } from './form';

export const returnTo = (state: unknown) => (state as { from?: string } | null)?.from ?? '/';

/** Email and password sign-in; returns to the page that asked for it. */
export function SignInPage() {
  const me = useMe();
  const signIn = useSignIn();
  const meta = useMeta();
  const navigate = useNavigate();
  const location = useLocation();
  const from = returnTo(location.state);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [missing, setMissing] = useState(false);

  if (me.data) return <Navigate to={from} replace />;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !password) {
      setMissing(true);
      return;
    }
    signIn.mutate(
      { email: email.trim(), password },
      { onSuccess: () => void navigate(from, { replace: true }) },
    );
  };

  const errors = serverErrors(signIn.error);
  const message =
    errors.form ??
    errors.email ??
    errors.password ??
    (missing ? 'Enter your email and password.' : undefined);
  const edit = (apply: () => void) => {
    apply();
    setMissing(false);
    if (signIn.error) signIn.reset();
  };

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to open your projects."
      footer={
        <>
          New to SystemCraft?{' '}
          <Link
            to="/signup"
            state={location.state}
            className="font-medium text-text underline underline-offset-4 hover:text-muted"
          >
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={submit} noValidate aria-describedby="signin-alert" className="space-y-4">
        <FormAlert id="signin-alert" message={message} />
        <Field id="signin-email" label="Email">
          <Input
            id="signin-email"
            type="email"
            autoComplete="email"
            autoFocus
            className="h-10"
            placeholder="you@company.com"
            value={email}
            invalid={Boolean(message) && !email.trim()}
            onChange={(e) => edit(() => setEmail(e.target.value))}
          />
        </Field>
        <Field id="signin-password" label="Password">
          <PasswordInput
            id="signin-password"
            autoComplete="current-password"
            placeholder="Your password"
            value={password}
            invalid={Boolean(message) && !password}
            onChange={(e) => edit(() => setPassword(e.target.value))}
          />
        </Field>
        <Button
          type="submit"
          variant="primary"
          size="lg"
          className="w-full"
          disabled={signIn.isPending}
        >
          {signIn.isPending ? (
            <Spinner />
          ) : (
            <>
              Sign in <ArrowRight className="h-4 w-4" />
            </>
          )}
        </Button>
      </form>
      {meta.data?.judgeAccess && (
        <JudgeAccess onEntered={() => void navigate(from, { replace: true })} />
      )}
    </AuthLayout>
  );
}

/** The judges' guest path (06 IAM-FR-13): shown only where the server opens it (crest). */
function JudgeAccess({ onEntered }: { onEntered: () => void }) {
  const judge = useJudgeSession();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [missing, setMissing] = useState(false);

  if (!open) {
    return (
      <p className="mt-6 text-center text-sm text-muted">
        Judging the hackathon?{' '}
        <button
          type="button"
          className="font-medium text-text underline underline-offset-4 hover:text-muted"
          onClick={() => setOpen(true)}
        >
          Judge access
        </button>
      </p>
    );
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (code.trim().length < 8) {
      setMissing(true);
      return;
    }
    judge.mutate({ accessCode: code.trim() }, { onSuccess: onEntered });
  };
  const errors = serverErrors(judge.error);
  const message =
    errors.form ?? errors.accessCode ?? (missing ? 'Enter the judge access code.' : undefined);

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-describedby="judge-alert"
      className="mt-6 space-y-4 border-t border-line pt-6"
    >
      <FormAlert id="judge-alert" message={message} />
      <Field id="judge-code" label="Judge access code">
        <PasswordInput
          id="judge-code"
          autoComplete="off"
          autoFocus
          placeholder="Code from the organisers' brief"
          value={code}
          invalid={Boolean(message)}
          onChange={(e) => {
            setCode(e.target.value);
            setMissing(false);
            if (judge.error) judge.reset();
          }}
        />
      </Field>
      <Button
        type="submit"
        variant="secondary"
        size="lg"
        className="w-full"
        disabled={judge.isPending}
      >
        {judge.isPending ? <Spinner /> : 'Enter as a judge'}
      </Button>
    </form>
  );
}
