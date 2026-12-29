import { z } from 'zod';
import { ISSUE_CODE_PARAM } from '../errors.js';
import { idSchema } from '../ids.js';
import { codePointLength, labelSchema, sanitiseLabel } from '../text.js';

// CONTRACTS §5.1 and §11: accounts, sessions, workspaces (the tenant), memberships, invitations and the
// audit trail (module 06, IAM-01).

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

/** 32 random bytes in base64url (43 characters). Only its SHA-256 is stored, and it is never an ID. */
export const INVITATION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const invitationTokenSchema = z
  .string()
  .regex(INVITATION_TOKEN_PATTERN, 'Expected an invitation token');

export const signupRequestSchema = z
  .strictObject({
    firstName: personNameSchema,
    lastName: personNameSchema,
    email: emailSchema,
    password: passwordSchema,
    /** Needed only when `GET /api/meta` reports `signup.accessCodeRequired` and no invitation is sent. */
    accessCode: z.string().min(8).max(128).optional(),
    /** Joins the inviting workspace instead of creating one; no access code is needed with it. */
    invitationToken: invitationTokenSchema.optional(),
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

// ── Workspaces and roles ───────────────────────────────────────────────────────────────────────

/** One role per membership (06 §2.2). */
export const ROLES = ['owner', 'admin', 'editor', 'viewer'] as const;
export const roleSchema = z.enum(ROLES);
export type Role = z.infer<typeof roleSchema>;

/** A role's rank: a member grants only roles at or below their own, and only owners touch owners. */
export const ROLE_RANK: Readonly<Record<Role, number>> = {
  viewer: 1,
  editor: 2,
  admin: 3,
  owner: 4,
};

/** `demo` is the Judges workspace (IAM-FR-13): its jobs are tagged `demo`. */
export const workspaceKindSchema = z.enum(['standard', 'demo']);
export type WorkspaceKind = z.infer<typeof workspaceKindSchema>;

export const WORKSPACE_NAME_MAX = 80;

/** A workspace name: sanitised like a label, 1–80 code points (over → E_TEXT_LIMIT). */
export const workspaceNameSchema = z
  .codec(z.string(), z.string(), { decode: sanitiseLabel, encode: (text) => text })
  .pipe(
    z
      .string()
      .min(1, 'Name is required')
      .refine((value) => codePointLength(value) <= WORKSPACE_NAME_MAX, {
        message: `At most ${WORKSPACE_NAME_MAX} characters`,
        params: { [ISSUE_CODE_PARAM]: 'E_TEXT_LIMIT', max: WORKSPACE_NAME_MAX },
      }),
  );

export const workspaceSchema = z
  .strictObject({
    workspaceId: idSchema('wsp'),
    name: z.string(),
    kind: workspaceKindSchema,
    createdAt: z.iso.datetime(),
    /** D-51: the personal workspace created at sign-up, which cannot be deleted. */
    isDefault: z.boolean().optional(),
  })
  .meta({ id: 'Workspace' });
export type Workspace = z.infer<typeof workspaceSchema>;

/** A workspace together with the caller's role in it. */
export const memberWorkspaceSchema = workspaceSchema
  .extend({ role: roleSchema })
  .meta({ id: 'MemberWorkspace' });
export type MemberWorkspace = z.infer<typeof memberWorkspaceSchema>;

/** `guest` is the shared Judges account opened by the judge access code (deviation D2). */
export const sessionInfoSchema = z.strictObject({
  kind: z.enum(['user', 'guest']),
  expiresAt: z.iso.datetime(),
});
export type SessionInfo = z.infer<typeof sessionInfoSchema>;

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
    session: sessionInfoSchema,
    onboarding: onboardingSchema,
    /** The workspace every project-scoped request works in; switched with `PUT /api/me/active-workspace`. */
    activeWorkspace: memberWorkspaceSchema,
    workspaces: z.array(memberWorkspaceSchema),
  })
  .meta({ id: 'Me' });
export type Me = z.infer<typeof meSchema>;

/** `not_started` replays the tour on its next page visit. */
export const updateOnboardingRequestSchema = z
  .strictObject({ tour: tourIdSchema, status: tourStatusSchema })
  .meta({ id: 'UpdateOnboardingRequest' });

export const setActiveWorkspaceRequestSchema = z
  .strictObject({ workspaceId: idSchema('wsp') })
  .meta({ id: 'SetActiveWorkspaceRequest' });

export const listWorkspacesResponseSchema = z
  .strictObject({ workspaces: z.array(memberWorkspaceSchema) })
  .meta({ id: 'ListWorkspacesResponse' });
export type ListWorkspacesResponse = z.infer<typeof listWorkspacesResponseSchema>;

export const createWorkspaceRequestSchema = z
  .strictObject({ name: workspaceNameSchema })
  .meta({ id: 'CreateWorkspaceRequest' });

export const renameWorkspaceRequestSchema = z
  .strictObject({ name: workspaceNameSchema })
  .meta({ id: 'RenameWorkspaceRequest' });

/** ADM-04 (D-51): the owner types the workspace's name to confirm a delete. */
export const deleteWorkspaceRequestSchema = z
  .strictObject({ confirmName: z.string().min(1).max(200) })
  .meta({ id: 'DeleteWorkspaceRequest' });
export type DeleteWorkspaceRequest = z.infer<typeof deleteWorkspaceRequestSchema>;

/** The workspace is hidden at once; its data is due for purging after `purgeAfter` (ISO 8601 UTC). */
export const deleteWorkspaceResponseSchema = z
  .strictObject({ status: z.literal('deleting'), purgeAfter: z.string() })
  .meta({ id: 'DeleteWorkspaceResponse' });
export type DeleteWorkspaceResponse = z.infer<typeof deleteWorkspaceResponseSchema>;

// ── Members ────────────────────────────────────────────────────────────────────────────────────

export const personSchema = z.strictObject({
  userId: idSchema('usr'),
  firstName: z.string(),
  lastName: z.string(),
  email: z.string(),
});
export type Person = z.infer<typeof personSchema>;

export const workspaceMemberSchema = personSchema
  .extend({ role: roleSchema, joinedAt: z.iso.datetime() })
  .meta({ id: 'WorkspaceMember' });
export type WorkspaceMember = z.infer<typeof workspaceMemberSchema>;

export const listWorkspaceMembersResponseSchema = z
  .strictObject({ members: z.array(workspaceMemberSchema) })
  .meta({ id: 'ListWorkspaceMembersResponse' });
export type ListWorkspaceMembersResponse = z.infer<typeof listWorkspaceMembersResponseSchema>;

export const updateWorkspaceMemberRequestSchema = z
  .strictObject({ role: roleSchema })
  .meta({ id: 'UpdateWorkspaceMemberRequest' });

/** Server-only: closes the member's live connections (SSE now, the collaboration socket in module 16). */
export type MembershipEvent = {
  type: 'member_removed' | 'role_changed';
  workspaceId: string;
  userId: string;
  role: Role | null;
};

// ── Invitations ────────────────────────────────────────────────────────────────────────────────

export const INVITATION_MAX_DAYS = 7;

export const invitationStatusSchema = z.enum(['pending', 'accepted', 'revoked', 'expired']);

/** Never carries the token: the link is returned once, by the creation route. */
export const invitationSchema = z
  .strictObject({
    invitationId: idSchema('inv'),
    workspaceId: idSchema('wsp'),
    role: roleSchema,
    email: z.string().nullable(),
    projectId: idSchema('prj').nullable(),
    createdBy: idSchema('usr'),
    createdAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
    acceptedAt: z.iso.datetime().nullable(),
    revokedAt: z.iso.datetime().nullable(),
    status: invitationStatusSchema,
  })
  .meta({ id: 'Invitation' });
export type Invitation = z.infer<typeof invitationSchema>;

export const createInvitationRequestSchema = z
  .strictObject({
    role: roleSchema,
    /** When set, only an account with this address can accept. */
    email: emailSchema.optional(),
    /** The project the invitee lands in; it must belong to the workspace. */
    projectId: idSchema('prj').optional(),
    expiresInDays: z.number().int().min(1).max(INVITATION_MAX_DAYS).default(INVITATION_MAX_DAYS),
  })
  .meta({ id: 'CreateInvitationRequest' });
export type CreateInvitationRequest = z.input<typeof createInvitationRequestSchema>;

export const createInvitationResponseSchema = z
  .strictObject({ invitation: invitationSchema, url: z.string() })
  .meta({ id: 'CreateInvitationResponse' });
export type CreateInvitationResponse = z.infer<typeof createInvitationResponseSchema>;

export const listInvitationsResponseSchema = z
  .strictObject({ invitations: z.array(invitationSchema) })
  .meta({ id: 'ListInvitationsResponse' });
export type ListInvitationsResponse = z.infer<typeof listInvitationsResponseSchema>;

/** What `/invite/:token` shows before anyone signs in. */
export const invitationPreviewSchema = z
  .strictObject({
    /** Lets a signed-in member see that they already belong to it (ACC-01). */
    workspaceId: idSchema('wsp'),
    workspaceName: z.string(),
    inviterName: z.string(),
    role: roleSchema,
    expiresAt: z.iso.datetime(),
    projectName: z.string().nullable(),
    /** The project the invitee lands in after accepting; null when none was named. */
    projectId: idSchema('prj').nullable(),
    email: z.string().nullable(),
  })
  .meta({ id: 'InvitationPreview' });
export type InvitationPreview = z.infer<typeof invitationPreviewSchema>;

export const acceptInvitationResponseSchema = z
  .strictObject({ workspaceId: idSchema('wsp'), projectId: idSchema('prj').nullable() })
  .meta({ id: 'AcceptInvitationResponse' });
export type AcceptInvitationResponse = z.infer<typeof acceptInvitationResponseSchema>;

// ── Audit and sessions ─────────────────────────────────────────────────────────────────────────

export const auditEventSchema = z
  .strictObject({
    auditId: idSchema('aud'),
    workspaceId: idSchema('wsp').nullable(),
    actorUserId: z.string().nullable(),
    actorName: z.string().nullable(),
    action: z.string(),
    targetType: z.string(),
    targetId: z.string().nullable(),
    details: z.record(z.string(), z.unknown()),
    at: z.iso.datetime(),
  })
  .meta({ id: 'AuditEvent' });
export type AuditEvent = z.infer<typeof auditEventSchema>;

export const listAuditResponseSchema = z
  .strictObject({ events: z.array(auditEventSchema), next: z.string().nullable() })
  .meta({ id: 'ListAuditResponse' });
export type ListAuditResponse = z.infer<typeof listAuditResponseSchema>;

export const sessionListItemSchema = z
  .strictObject({
    sessionId: idSchema('ses'),
    kind: z.enum(['user', 'guest']),
    workspaceId: idSchema('wsp'),
    createdAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
    current: z.boolean(),
  })
  .meta({ id: 'SessionListItem' });
export type SessionListItem = z.infer<typeof sessionListItemSchema>;

export const listSessionsResponseSchema = z
  .strictObject({ sessions: z.array(sessionListItemSchema) })
  .meta({ id: 'ListSessionsResponse' });
export type ListSessionsResponse = z.infer<typeof listSessionsResponseSchema>;
