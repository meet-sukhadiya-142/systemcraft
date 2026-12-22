import { ArrowRight } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { useMe, useSignIn } from '@/shared/api/queries';
import { Button, Input, Spinner } from '@/shared/ui';
import { AuthLayout, Field, PasswordInput } from './AuthLayout';
import { FormAlert } from './FormAlert';
import { serverErrors } from './form';

export const returnTo = (state: unknown) => (state as { from?: string } | null)?.from ?? '/';

/** Email and password sign-in; returns to the page that asked for it. */
export function SignInPage() {
  const me = useMe();
  const signIn = useSignIn();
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
            className="font-medium text-accent hover:underline"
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
    </AuthLayout>
  );
}
