import { sql } from 'drizzle-orm';
import { bigint, timestamp } from 'drizzle-orm/pg-core';

// Column helpers shared by the module schema files (CONTRACTS §9).
export const createdAt = () =>
  timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
export const tstz = (name: string) => timestamp(name, { withTimezone: true });
export const microUsd = (name: string) => bigint(name, { mode: 'number' });
export const emptyTextArray = sql`'{}'::text[]`;
