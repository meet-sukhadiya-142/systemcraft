import { sql } from 'drizzle-orm';
import { check, index, jsonb, pgTable, text, timestamp, unique } from 'drizzle-orm/pg-core';
import { projects } from './editor.js';
import { workspaces } from './tenancy.js';

// Module 06 (accounts, sessions, memberships, invitations and the audit trail). CONTRACTS §9 is the source
// of truth. Identity data is platform data: it stays outside row-level security, and every route reaches
// it through the request context, never through a workspace ID the client names.
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const ROLE_CHECK = sql`IN ('owner','admin','editor','viewer')`;

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  /** Stored trimmed and lower-cased by the API, so a plain unique constraint is enough. */
  email: text('email').notNull().unique('users_email_key'),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull(),
  passwordHash: text('password_hash').notNull(),
  onboarding: jsonb('onboarding').notNull().default({}),
  createdAt: createdAt(),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
});

/** One row per sign-in; the sealed cookie carries only the ID. `workspace_id` is the active workspace. */
export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    kind: text('kind').notNull().default('user'),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    createdAt: createdAt(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (t) => [
    check('sessions_kind', sql`${t.kind} IN ('user','guest')`),
    index('sessions_user_idx').on(t.userId),
    index('sessions_workspace_user_idx').on(t.workspaceId, t.userId),
  ],
);

export const memberships = pgTable(
  'memberships',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    role: text('role').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('memberships_workspace_user').on(t.workspaceId, t.userId),
    check('memberships_role', sql`${t.role} ${ROLE_CHECK}`),
    index('memberships_user_idx').on(t.userId),
  ],
);

/** Single-use invitation links; only the token's SHA-256 is stored. */
export const invitations = pgTable(
  'invitations',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    role: text('role').notNull(),
    tokenHash: text('token_hash').notNull().unique('invitations_token_hash_key'),
    email: text('email'),
    projectId: text('project_id').references(() => projects.id),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedBy: text('accepted_by').references(() => users.id),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    check('invitations_role', sql`${t.role} ${ROLE_CHECK}`),
    index('invitations_workspace_idx').on(t.workspaceId, t.createdAt),
  ],
);

/** IAM-FR-16; platform rows (failed sign-ins) have no workspace. */
export const auditEvents = pgTable(
  'audit_events',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').references(() => workspaces.id),
    actorUserId: text('actor_user_id'),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id'),
    details: jsonb('details').notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index('audit_events_workspace_created').on(t.workspaceId, t.createdAt.desc())],
);
