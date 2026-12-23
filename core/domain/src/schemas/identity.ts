import { z } from 'zod';
import { ISSUE_CODE_PARAM } from '../errors.js';
import { idSchema } from '../ids.js';
import { codePointLength, labelSchema } from '../text.js';

// CONTRACTS §5.1 accounts, sessions, onboarding and project members (module 06 IAM-03 core subset).

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;
export const EMAIL_MAX = 254;

/** Trimmed and lower-cased, so one address always maps to one account. */
export const emailSchema = z
  .codec(z.string(), z.string(), {
    decode: (text) => text.normalize('NFC').trim().toLowerCase(),
    encode: (text) => text,
  })
  .pipe(z.email('Enter a valid email address').max(EMAIL_MAX));

const weak = { [ISSUE_CODE_PARAM]: 'E_WEAK_PASSWORD' };

/** 10–128 code points; anything else answers E_WEAK_PASSWORD. Never trimmed or normalised. */
export const passwordSchema = z
  .string()
  .refine((value) => codePointLength(value) >= PASSWORD_MIN, {
    message: `At least ${PASSWORD_MIN} characters`,
    params: weak,
  })
  .refine((value) => codePointLength(value) <= PASSWORD_MAX, {
    message: `At most ${PASSWORD_MAX} characters`,
    params: weak,
  });

const personNameSchema = labelSchema.pipe(z.string().min(1, 'Required'));

export const signupRequestSchema = z
  .strictObject({
    firstName: personNameSchema,
    lastName: personNameSchema,
    email: emailSchema,
    password: passwordSchema,
    /** Needed only when `GET /api/meta` reports `signup.accessCodeRequired` (preview and crest). */
    accessCode: z.string().min(8).max(128).optional(),
  })
  .meta({ id: 'SignupRequest' });
export type SignupRequest = z.input<typeof signupRequestSchema>;

/** The password is checked only against the stored hash, so any length up to the maximum is accepted here. */
export const loginRequestSchema = z
  .strictObject({
    email: emailSchema,
    password: z
      .string()
      .min(1)
      .max(PASSWORD_MAX * 4),
  })
  .meta({ id: 'LoginRequest' });
export type LoginRequest = z.input<typeof loginRequestSchema>;

/** The judges' guest path (06 IAM-FR-13): the judge access code, accepted only on crest. */
export const judgeSessionRequestSchema = z
  .strictObject({ accessCode: z.string().min(8).max(128) })
  .meta({ id: 'JudgeSessionRequest' });
export type JudgeSessionRequest = z.input<typeof judgeSessionRequestSchema>;

export const userSchema = z
  .strictObject({
    userId: idSchema('usr'),
    email: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'User' });
export type User = z.infer<typeof userSchema>;

export const TOURS = ['home', 'editor'] as const;
export const tourIdSchema = z.enum(TOURS);
export type TourId = z.infer<typeof tourIdSchema>;
export const tourStatusSchema = z.enum(['not_started', 'completed', 'dismissed']);
export type TourStatus = z.infer<typeof tourStatusSchema>;

export const onboardingSchema = z
  .strictObject({ tours: z.strictObject({ home: tourStatusSchema, editor: tourStatusSchema }) })
  .meta({ id: 'Onboarding' });
export type Onboarding = z.infer<typeof onboardingSchema>;

export const meSchema = z
  .strictObject({
    user: userSchema,
    session: z.strictObject({ expiresAt: z.iso.datetime() }),
    onboarding: onboardingSchema,
  })
  .meta({ id: 'Me' });
export type Me = z.infer<typeof meSchema>;

/** `not_started` replays the tour on its next page visit. */
export const updateOnboardingRequestSchema = z
  .strictObject({ tour: tourIdSchema, status: tourStatusSchema })
  .meta({ id: 'UpdateOnboardingRequest' });

// ── Project members ────────────────────────────────────────────────────────────────────────────

export const projectRoleSchema = z.enum(['owner', 'editor', 'viewer']);
export type ProjectRole = z.infer<typeof projectRoleSchema>;
/** The roles an owner can grant; ownership itself never moves through sharing. */
export const shareRoleSchema = z.enum(['editor', 'viewer']);
export type ShareRole = z.infer<typeof shareRoleSchema>;

export const personSchema = z.strictObject({
  userId: idSchema('usr'),
  firstName: z.string(),
  lastName: z.string(),
  email: z.string(),
});
export type Person = z.infer<typeof personSchema>;

export const projectMemberSchema = personSchema
  .extend({ role: projectRoleSchema, addedAt: z.iso.datetime() })
  .meta({ id: 'ProjectMember' });
export type ProjectMember = z.infer<typeof projectMemberSchema>;

export const listMembersResponseSchema = z
  .strictObject({ members: z.array(projectMemberSchema) })
  .meta({ id: 'ListMembersResponse' });
export type ListMembersResponse = z.infer<typeof listMembersResponseSchema>;

export const addMemberRequestSchema = z
  .strictObject({ email: emailSchema, role: shareRoleSchema })
  .meta({ id: 'AddMemberRequest' });

export const updateMemberRequestSchema = z
  .strictObject({ role: shareRoleSchema })
  .meta({ id: 'UpdateMemberRequest' });
