import { PASSWORD_MIN } from '@systemcraft/domain';
import { ArrowRight, Check } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { useMe, useMeta, useSignUp } from '@/shared/api/queries';
import { Button, Input, Spinner, cn } from '@/shared/ui';
import { AuthLayout, Field, PasswordInput, describedBy } from './AuthLayout';
import { FormAlert } from './FormAlert';
import { type FieldErrors, type SignUpFields, checkSignUp, serverErrors } from './form';
import { returnTo } from './SignInPage';

const EMPTY: SignUpFields = {
  firstName: '',
  lastName: '',
  email: '',
  password: '',
  accessCode: '',
};

/** First-run sign-up: name, email and password; the access code only where the server asks for one. */
export function SignUpPage() {
  const me = useMe();
  const meta = useMeta();
  const signUp = useSignUp();
  const navigate = useNavigate();
  const location = useLocation();
  const [fields, setFields] = useState(EMPTY);
  const [touched, setTouched] = useState<Partial<Record<keyof SignUpFields, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [server, setServer] = useState<FieldErrors>({});
  const codeRequired = meta.data?.signup.accessCodeRequired ?? false;

  if (me.data) return <Navigate to={returnTo(location.state)} replace />;

  const local = checkSignUp(fields, codeRequired);
  const errorOf = (key: keyof SignUpFields) =>
    server[key] ?? (submitted || touched[key] ? local[key] : undefined);

  const set = (key: keyof SignUpFields) => (event: { target: { value: string } }) => {
    setFields((f) => ({ ...f, [key]: event.target.value }));
    if (server[key] || server.form)
      setServer((prev) => {
        const next = { ...prev };
        delete next[key];
        delete next.form;
        return next;
      });
  };
  const blur = (key: keyof SignUpFields) => () =>
    fields[key] && setTouched((t) => ({ ...t, [key]: true }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (Object.keys(local).length > 0) {
      const first = (['firstName', 'lastName', 'email', 'password', 'accessCode'] as const).find(
        (key) => local[key],
      );
      if (first) document.getElementById(`signup-${first}`)?.focus();
      return;
    }
    signUp.mutate(
      {
        firstName: fields.firstName,
        lastName: fields.lastName,
        email: fields.email.trim(),
        password: fields.password,
        ...(codeRequired ? { accessCode: fields.accessCode.trim() } : {}),
      },
      {
        // New accounts land on the home page, where the welcome tour starts.
        onSuccess: () => void navigate('/', { replace: true }),
        onError: (error) => setServer(serverErrors(error)),
      },
    );
  };

  const longEnough = [...fields.password].length >= PASSWORD_MIN;
  const passwordError = errorOf('password');

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Start designing in under a minute."
      footer={
        <>
          Already have an account?{' '}
          <Link
            to="/signin"
            state={location.state}
            className="font-medium text-text underline underline-offset-4 hover:text-muted"
          >
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} noValidate aria-describedby="signup-alert" className="space-y-4">
        <FormAlert id="signup-alert" message={server.form} />
        <div className="grid grid-cols-2 gap-3">
          <TextField
            id="signup-firstName"
            label="First name"
            autoComplete="given-name"
            autoFocus
            value={fields.firstName}
            error={errorOf('firstName')}
            onChange={set('firstName')}
            onBlur={blur('firstName')}
          />
          <TextField
            id="signup-lastName"
            label="Last name"
            autoComplete="family-name"
            value={fields.lastName}
            error={errorOf('lastName')}
            onChange={set('lastName')}
            onBlur={blur('lastName')}
          />
        </div>
        <TextField
          id="signup-email"
          label="Work email"
          type="email"
          autoComplete="email"
          placeholder="you@company.com"
          value={fields.email}
          error={errorOf('email')}
          onChange={set('email')}
          onBlur={blur('email')}
          extra={
            server.email && server.email.includes('already exists') ? (
              <Link
                to="/signin"
                state={location.state}
                className="font-medium text-text underline underline-offset-4 hover:text-muted"
              >
                Sign in instead
              </Link>
            ) : null
          }
        />
        <Field
          id="signup-password"
          label="Password"
          error={passwordError}
          hint={
            <span className={cn('flex items-center gap-1.5', longEnough && 'text-healthy')}>
              <Check className={cn('h-3.5 w-3.5', !longEnough && 'opacity-40')} aria-hidden />
              At least {PASSWORD_MIN} characters
            </span>
          }
        >
          <PasswordInput
            id="signup-password"
            autoComplete="new-password"
            placeholder="Create a password"
            value={fields.password}
            invalid={Boolean(passwordError)}
            aria-describedby={describedBy('signup-password', passwordError, true)}
            onChange={set('password')}
            onBlur={blur('password')}
          />
        </Field>
        {codeRequired && (
          <TextField
            id="signup-accessCode"
            label="Access code"
            type="password"
            autoComplete="off"
            placeholder="From your team admin"
            hint="This environment is invite-only."
            value={fields.accessCode}
            error={errorOf('accessCode')}
            onChange={set('accessCode')}
            onBlur={blur('accessCode')}
          />
        )}
        <Button
          type="submit"
          variant="primary"
          size="lg"
          className="w-full"
          disabled={signUp.isPending}
        >
          {signUp.isPending ? (
            <Spinner />
          ) : (
            <>
              Create account <ArrowRight className="h-4 w-4" />
            </>
          )}
        </Button>
      </form>
    </AuthLayout>
  );
}

function TextField({
  id,
  label,
  error,
  hint,
  extra,
  ...input
}: {
  id: string;
  label: string;
  error?: string | undefined;
  hint?: string;
  extra?: React.ReactNode;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <Field
      id={id}
      label={label}
      error={
        error && extra ? (
          <>
            {error}. {extra}
          </>
        ) : (
          error
        )
      }
      hint={hint}
    >
      <Input
        id={id}
        className="h-10"
        invalid={Boolean(error)}
        aria-describedby={describedBy(id, error, Boolean(hint))}
        {...input}
      />
    </Field>
  );
}
