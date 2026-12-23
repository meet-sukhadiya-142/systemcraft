import { integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { users } from './identity.js';
import { workspaces } from './tenancy.js';

// Module 07 ADM-02: stored settings. Empty tables mean every key resolves to its code or environment
// default (CFG-01). CONTRACTS §9 is the source of truth.
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

export const platformSettings = pgTable('platform_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  version: integer('version').notNull().default(1),
  updatedBy: text('updated_by').references(() => users.id),
  updatedAt: updatedAt(),
});

/** One row per workspace; `overrides` holds quota overrides that only platform administrators set. */
export const workspaceSettings = pgTable('workspace_settings', {
  workspaceId: text('workspace_id')
    .primaryKey()
    .references(() => workspaces.id),
  settings: jsonb('settings').notNull().default({}),
  overrides: jsonb('overrides').notNull().default({}),
  version: integer('version').notNull().default(1),
  updatedBy: text('updated_by').references(() => users.id),
  updatedAt: updatedAt(),
});
