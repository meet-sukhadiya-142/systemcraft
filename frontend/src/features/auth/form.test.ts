import { describe, expect, it } from 'vitest';
import { ApiError } from '@/shared/api/client';
import { checkSignUp, serverErrors } from './form';

const valid = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'ada@example.com',
  password: 'analytical-engine',
  accessCode: '',
};

describe('checkSignUp', () => {
  it('accepts a complete form', () => {
    expect(checkSignUp(valid, false)).toEqual({});
  });

  it('names each missing or invalid field', () => {
    expect(
      checkSignUp(
        { ...valid, firstName: ' ', lastName: '', email: 'ada@', password: 'short' },
        false,
      ),
    ).toEqual({
      firstName: 'Required',
      lastName: 'Required',
      email: 'Enter a valid email address',
      password: 'Use at least 10 characters',
    });
  });

  it('rejects the email as password and asks for the access code only when required', () => {
    const same = { ...valid, email: 'ada.lovelace@x.io', password: 'Ada.Lovelace@x.io' };
    expect(checkSignUp(same, false).password).toBe('Choose a password that is not your email');
    expect(checkSignUp(valid, true).accessCode).toBeDefined();
    expect(checkSignUp({ ...valid, accessCode: 'letmein-123' }, true)).toEqual({});
  });
});

describe('serverErrors', () => {
  it('puts field errors next to their field', () => {
    expect(serverErrors(new ApiError(409, 'E_EMAIL_TAKEN', 'x'))).toEqual({
      email: 'An account with this email already exists',
    });
    expect(
      serverErrors(new ApiError(422, 'E_WEAK_PASSWORD', 'Too weak', [{ field: '/password' }])),
    ).toEqual({ password: 'Too weak' });
  });

  it('explains wrong credentials and rate limits for the whole form', () => {
    expect(serverErrors(new ApiError(401, 'E_INVALID_CREDENTIALS', 'x')).form).toBe(
      'Email or password is incorrect.',
    );
    expect(serverErrors(new ApiError(429, 'E_RATE_LIMITED', 'x', [], undefined, 30)).form).toBe(
      'Too many attempts. Try again in 30 s.',
    );
  });
});
