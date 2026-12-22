import { integer, jsonb, pgTable, text, timestamp, unique } from 'drizzle-orm/pg-core';
import { projects } from './editor.js';

// Module 03 (calculation engine).
export const engineRuns = pgTable(
  'engine_runs',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    inputHash: text('input_hash').notNull(),
    input: jsonb('input').notNull(),
    result: jsonb('result').notNull(),
    resultHash: text('result_hash').notNull(),
    versions: jsonb('versions').notNull(),
    durationMs: integer('duration_ms').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('engine_runs_project_input').on(t.projectId, t.inputHash)],
);
