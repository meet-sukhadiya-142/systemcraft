import { z } from 'zod';
import { TaskId, type TaskId as TaskIdType } from '@systemcraft/domain';

// DEV-3 §4 routing: task profiles (A§2.2, errata 2026-12-19) and the output caps adopted exactly from A§10.2. Model IDs
// live only in MODEL_ROUTES (T1 and probe environment), never in code.

export type TaskProfile = 'fast' | 'design' | 'explain' | 'critic';

export const TASK_PROFILES = {
  extract: 'fast',
  advisor_plan: 'fast',
  topology: 'design',
  architect_moves: 'design',
  advisor_answer: 'explain',
  report: 'explain',
  draft_explain: 'explain',
  architect_explain: 'explain',
  review: 'critic',
} as const satisfies Record<TaskIdType, TaskProfile>;

/** Output tokens per task (A§10.2); a route that cannot honour a cap is an A change, never a local edit. */
export const OUTPUT_CAPS = {
  extract: 800,
  advisor_plan: 300,
  topology: 2_000,
  architect_moves: 600,
  advisor_answer: 1_500,
  draft_explain: 1_500,
  architect_explain: 1_500,
  report: 1_500,
  review: 1_500,
} as const satisfies Record<TaskIdType, number>;

const ModelId = z.string().min(1);

/** `primary: null` = the profile has no qualified model; with no qualified fallback, `fallback` is null. */
export const ModelRoute = z
  .strictObject({ primary: ModelId.nullable(), fallback: ModelId.nullable() })
  .refine((route) => route.primary !== null || route.fallback === null, {
    message: 'A route without a primary has no fallback',
  });
export type ModelRoute = z.infer<typeof ModelRoute>;

/** MODEL_ROUTES: task → { primary, fallback }. A task that is absent is unavailable (E_ROUTE_UNAVAILABLE). */
export const ModelRoutes = z.partialRecord(TaskId, ModelRoute);
export type ModelRoutes = z.infer<typeof ModelRoutes>;

export function parseModelRoutes(
  json: string,
): { ok: true; routes: ModelRoutes } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, error: 'MODEL_ROUTES must be valid JSON' };
  }
  const parsed = ModelRoutes.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: `MODEL_ROUTES must map task IDs to { primary, fallback }: ${parsed.error.issues
        .map((issue) => `${issue.path.join('.') || '(root)'} ${issue.message}`)
        .join('; ')}`,
    };
  }
  return { ok: true, routes: parsed.data };
}

/** The usable route for a task, or null when its profile has no qualified primary (E_ROUTE_UNAVAILABLE). */
export function routeFor(
  routes: ModelRoutes,
  task: TaskIdType,
): { primary: string; fallback: string | null } | null {
  const route = routes[task];
  if (route === undefined || route.primary === null) return null;
  return { primary: route.primary, fallback: route.fallback };
}
