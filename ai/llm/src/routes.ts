import {
  AI_EFFORTS,
  type AiEffort,
  type EffortRoutesOverride,
  effortRank,
  effortRoutesOverrideSchema,
  LLM_OUTPUT_MODES,
  LLM_PROFILES,
  type LlmProfile,
  type LlmRoute,
  llmRouteSchema,
} from '@systemcraft/domain';

// Task → profile map (ARCHITECTURE §2.2) and output caps per task (ARCHITECTURE §10.2, adopted exactly).

export const PROFILES = LLM_PROFILES;
export type Profile = LlmProfile;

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
  advisor_plan: 1200,
  topology: 4000,
  architect_moves: 600,
  advisor_answer: 1500,
  report: 1500,
  draft_explain: 1500,
  architect_explain: 1500,
  review: 1500,
};

/** The most output one attempt may ask for, however often it was cut off: about what fits the request timeout. */
export const MAX_OUTPUT_TOKENS = 16_000;

/**
 * How a route asks for JSON (LLM-FR-16): `json_schema` (strict structured output, where the route supports it),
 * `json_object` (JSON-only mode, the default) or `text` (no response format, for a route the probe found to refuse
 * the parameter). Every answer is validated locally with the task's schema whichever mode is used.
 */
export const OUTPUT_MODES = LLM_OUTPUT_MODES;
export type OutputMode = (typeof OUTPUT_MODES)[number];

/** The canonical route schema lives in core/domain (schemas/llm.ts); ai/llm re-exports it. */
export const routeSchema = llmRouteSchema;
export type Route = LlmRoute;
export type Routes = Record<Profile, Route>;
/** One route set per AI effort level. */
export type EffortRoutes = Record<AiEffort, Routes>;
export { effortRoutesOverrideSchema };
export type { EffortRoutesOverride };

/** Parses `LLM_MODEL_ROUTES`; returns null when it is not valid JSON of the right shape. */
export function parseRoutesOverride(json: string): EffortRoutesOverride | null {
  try {
    const parsed = effortRoutesOverrideSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * The route of a profile at the requested effort: the effort's own route when its primary is set, else the
 * next lower effort's (high → medium → low). Never steps up; null when no lower effort routes the profile.
 */
export function routeFor(
  efforts: EffortRoutes,
  effort: AiEffort,
  profile: Profile,
): { route: Route; effort: AiEffort } | null {
  for (let rank = effortRank(effort); rank >= 0; rank--) {
    const level = AI_EFFORTS[rank]!;
    const route = efforts[level][profile];
    if (route.primary !== null) return { route, effort: level };
  }
  return null;
}

/** Every model a route set may send to across all efforts, primaries first. */
export const routedModels = (efforts: EffortRoutes): string[] => [
  ...new Set(
    AI_EFFORTS.flatMap((effort) =>
      PROFILES.flatMap((p) => [efforts[effort][p].primary, efforts[effort][p].fallback]),
    ).filter((m): m is string => m !== null),
  ),
];

export interface RouteVerification {
  /** The routes to use: a missing primary falls to its listed fallback, otherwise the profile is blocked. */
  routes: EffortRoutes;
  /** Every routed primary is listed. */
  verified: boolean;
  missing: string[];
  /** Efforts whose four profiles all kept a non-null primary after verification, with no step-down. */
  available: AiEffort[];
}

/** Discovery (module 09 §2.3): checks the routes of every effort against `GET /v1/models`. */
export function verifyRoutes(efforts: EffortRoutes, listed: Iterable<string>): RouteVerification {
  const models = new Set(listed);
  const missing = routedModels(efforts).filter((m) => !models.has(m));
  const routes = {} as EffortRoutes;
  const available: AiEffort[] = [];
  for (const effort of AI_EFFORTS) {
    const effective = {} as Routes;
    let full = true;
    for (const profile of PROFILES) {
      const { primary, fallback, ...options } = efforts[effort][profile];
      const usableFallback = fallback !== null && models.has(fallback) ? fallback : null;
      effective[profile] =
        primary !== null && models.has(primary)
          ? { primary, fallback: usableFallback, ...options }
          : { primary: usableFallback, fallback: null, ...options };
      if (effective[profile].primary === null || effective[profile].primary !== primary)
        full = false;
    }
    routes[effort] = effective;
    if (full) available.push(effort);
  }
  return { routes, verified: missing.length === 0, missing, available };
}
