import { PASSWORD_MIN, signupRequestSchema } from '@systemcraft/domain';
import { isApiError } from '@/shared/api/client';

export type SignUpFields = {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  accessCode: string;
};
export type FieldErrors = Partial<Record<keyof SignUpFields | 'form', string>>;

const FIELDS = new Set(['firstName', 'lastName', 'email', 'password', 'accessCode']);

/** Client-side checks before sending, using the same schema the server applies. */
export function checkSignUp(fields: SignUpFields, accessCodeRequired: boolean): FieldErrors {
  const errors: FieldErrors = {};
  const parsed = signupRequestSchema.safeParse({
    firstName: fields.firstName,
    lastName: fields.lastName,
    email: fields.email,
    password: fields.password,
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? 'form') as keyof FieldErrors;
      // Names say 'Required' or 'At most 60 characters' (the schema's own message).
      errors[key] ??=
        key === 'password' ? `Use at least ${PASSWORD_MIN} characters` : issue.message;
    }
  }
  if (
    fields.password &&
    fields.password.normalize('NFC').trim().toLowerCase() ===
      fields.email.normalize('NFC').trim().toLowerCase()
  )
    errors.password ??= 'Choose a password that is not your email';
  if (accessCodeRequired && fields.accessCode.trim().length < 8)
    errors.accessCode = "Enter your team's access code";
  return errors;
}

const byCode: Record<string, string> = {
  E_INVALID_CREDENTIALS: 'Email or password is incorrect.',
  E_NETWORK: 'Cannot reach the server. Check your connection and retry.',
};

const waitText = (seconds: number) =>
  seconds < 90 ? `${Math.max(1, Math.ceil(seconds))} s` : `${Math.ceil(seconds / 60)} min`;

/** Turns a server answer into errors next to the fields they concern, or one message for the form. */
export function serverErrors(error: unknown): FieldErrors {
  if (!error) return {};
  if (!isApiError(error))
    return { form: error instanceof Error ? error.message : 'Request failed' };
  if (error.code === 'E_RATE_LIMITED')
    return {
      form:
        error.retryAfterSec === undefined
          ? 'Too many attempts. Wait a minute and try again.'
          : `Too many attempts. Try again in ${waitText(error.retryAfterSec)}.`,
    };
  if (error.code === 'E_EMAIL_TAKEN') return { email: 'An account with this email already exists' };
  if (error.code === 'E_ACCESS_DENIED') return { accessCode: 'That access code is not valid' };
  const field = error.details
    .find((d) => d.field)
    ?.field?.replace(/^\//, '')
    .split('/')[0];
  if (field && FIELDS.has(field)) return { [field]: error.message };
  return { form: byCode[error.code] ?? error.message };
}
