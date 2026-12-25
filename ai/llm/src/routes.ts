import { z } from 'zod';

// Task → profile map (ARCHITECTURE §2.2) and output caps per task (ARCHITECTURE §10.2, adopted exactly).

export const PROFILES = ['fast', 'design', 'explain', 'critic'] as const;
export type Profile = (typeof PROFILES)[number];

export const TASK_PROFILE = {
  extract: 'fast',
  advisor_plan: 'fast',
  topology: 'design',
  architect_moves: 'design',
  advisor_answer: 'explain',
  report: 'explain',
  draft_explain: 'explain',
  architect_explain: 'explain',
  review: 'critic',
} as const satisfies Record<string, Profile>;
export type Task = keyof typeof TASK_PROFILE;
export const TASKS = Object.keys(TASK_PROFILE) as Task[];

export const OUTPUT_CAPS: Record<Task, number> = {
  extract: 1600,
  advisor_plan: 800,
  topology: 4000,
  architect_moves: 600,
  advisor_answer: 1500,
  report: 1500,
  draft_explain: 1500,
  architect_explain: 1500,
  review: 1500,
};

const modelName = z.string().min(1).max(200).nullable();

/**
 * How a route asks for JSON (LLM-FR-16): `json_schema` (strict structured output, where the route supports it),
 * `json_object` (JSON-only mode, the default) or `text` (no response format, for a route the probe found to refuse
 * the parameter). Every answer is validated locally with the task's schema whichever mode is used.
 */
export const OUTPUT_MODES = ['json_schema', 'json_object', 'text'] as const;
export type OutputMode = (typeof OUTPUT_MODES)[number];

export const routeSchema = z.strictObject({
  primary: modelName,
  fallback: modelName,
  reasoningEffort: z.enum(['low', 'medium', 'high']).optional(),
  output: z.enum(OUTPUT_MODES).optional(),
});
export type Route = z.infer<typeof routeSchema>;
export type Routes = Record<Profile, Route>;

/** `LLM_MODEL_ROUTES`: any subset of the profiles; the rest keep the preset's routes. */
export const routesOverrideSchema = z.strictObject({
  fast: routeSchema.optional(),
  design: routeSchema.optional(),
  explain: routeSchema.optional(),
  critic: routeSchema.optional(),
});

/** Parses `LLM_MODEL_ROUTES`; returns null when it is not valid JSON of the right shape. */
export function parseRoutesOverride(json: string): Partial<Routes> | null {
  try {
    const parsed = routesOverrideSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Every model a route may send to, primaries first. */
export const routedModels = (routes: Routes): string[] => [
  ...new Set(
    PROFILES.flatMap((p) => [routes[p].primary, routes[p].fallback]).filter(
      (m): m is string => m !== null,
    ),
  ),
];

export interface RouteVerification {
  /** The routes to use: a missing primary falls to its listed fallback, otherwise the profile is blocked. */
  routes: Routes;
  /** Every routed primary is listed. */
  verified: boolean;
  missing: string[];
}

/** Discovery (module 09 §2.3): checks the routes against `GET /v1/models`. */
export function verifyRoutes(routes: Routes, listed: Iterable<string>): RouteVerification {
  const models = new Set(listed);
  const missing = routedModels(routes).filter((m) => !models.has(m));
  const effective = {} as Routes;
  for (const profile of PROFILES) {
    const { primary, fallback, ...options } = routes[profile];
    const usableFallback = fallback !== null && models.has(fallback) ? fallback : null;
    effective[profile] =
      primary !== null && models.has(primary)
        ? { primary, fallback: usableFallback, ...options }
        : { primary: usableFallback, fallback: null, ...options };
  }
  return { routes: effective, verified: missing.length === 0, missing };
}
