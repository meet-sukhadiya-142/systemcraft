import { sql } from 'drizzle-orm';
import { check, customType, jsonb, pgTable, text, timestamp, unique } from 'drizzle-orm/pg-core';
import { users } from './identity.js';
import { workspaces } from './tenancy.js';

// Module 09 (KEY-02, D-44 as built under D-50): a workspace's own AI provider key. CONTRACTS §9 is the source
// of truth. The key is sealed with AES-256-GCM before it reaches this table; row-level security keeps each
// workspace's rows to itself (migration 0004).
const ts = (name: string) => timestamp(name, { withTimezone: true });
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

export const providerCredentials = pgTable(
  'provider_credentials',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    provider: text('provider').notNull(),
    /** The origin the key was checked against (confidential, never logged); part of the sealed data. */
    endpoint: text('endpoint').notNull(),
    /** The sealed key followed by its 16-byte GCM tag; read only by the call path and the key check. */
    ciphertext: bytea('ciphertext').notNull(),
    nonce: bytea('nonce').notNull(),
    kekId: text('kek_id').notNull(),
    last4: text('last4').notNull(),
    status: text('status').notNull().default('valid'),
    /** The effective routes per AI level from the last check (model names; never returned by the API). */
    routes: jsonb('routes'),
    /** The AI levels the last check found usable. */
    efforts: text('efforts').array().notNull().default([]),
    checkedAt: ts('checked_at').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    updatedBy: text('updated_by')
      .notNull()
      .references(() => users.id),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
    lastUsedAt: ts('last_used_at'),
  },
  (t) => [
    unique('provider_credentials_workspace_provider').on(t.workspaceId, t.provider),
    check('provider_credentials_provider', sql`${t.provider} IN ('crest','openai')`),
    check(
      'provider_credentials_endpoint',
      sql`${t.endpoint} LIKE 'https://%' AND char_length(${t.endpoint}) <= 512`,
    ),
    check('provider_credentials_nonce', sql`octet_length(${t.nonce}) = 12`),
    check('provider_credentials_last4', sql`char_length(${t.last4}) = 4`),
    // 'unchecked': saved with "Save", not yet tested against the provider (D-50).
    check('provider_credentials_status', sql`${t.status} IN ('valid','invalid','unchecked')`),
  ],
);
