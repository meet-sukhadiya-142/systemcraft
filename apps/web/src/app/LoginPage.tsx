import { useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ApiError, errorMessage } from '../api/client';
import { queryKeys } from '../api/queries';
import { login, safeNextPath } from '../api/session';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';

function loginError(error: unknown): string {
  if (error instanceof ApiError && error.code === 'E_RATE_LIMITED') {
    const wait = error.retryAfterSec === null ? 'later' : `in ${error.retryAfterSec} s`;
    return `${error.message} Try again ${wait}.`;
  }
  return errorMessage(error);
}

/** CONTRACTS §5.1: the team (or judge) access code buys a session cookie. */
export function LoginPage() {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const client = useQueryClient();
  const inputId = useId();
  const errorId = useId();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await login(code);
      await client.invalidateQueries({ queryKey: queryKeys.session });
      await navigate(safeNextPath(params.get('next')), { replace: true });
    } catch (failure) {
      setError(loginError(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <form
        onSubmit={(event) => void submit(event)}
        className="flex w-full max-w-sm flex-col gap-4 rounded-lg border p-6 shadow-sm"
        aria-label="Log in"
      >
        <h1 className="text-lg font-semibold">Log in to SystemCraft</h1>
        <div className="flex flex-col gap-2">
          <Label htmlFor={inputId}>Access code</Label>
          <Input
            id={inputId}
            type="password"
            autoComplete="current-password"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            aria-invalid={error !== null}
            aria-describedby={error === null ? undefined : errorId}
            required
          />
        </div>
        {error === null ? null : (
          <p id={errorId} role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" disabled={pending || code.length === 0}>
          {pending ? 'Checking…' : 'Log in'}
        </Button>
      </form>
    </div>
  );
}
