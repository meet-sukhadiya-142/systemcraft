import { integer, jsonb, pgTable, text, unique } from 'drizzle-orm/pg-core';
import { createdAt } from './columns.js';
import { projects } from './editor.js';

// CONTRACTS §9 tables owned by module 03 Calculation engine. Foreign keys to other modules' tables import them from their file.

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
    createdAt: createdAt(),
  },
  (t) => [unique('engine_runs_project_id_input_hash_key').on(t.projectId, t.inputHash)],
);
