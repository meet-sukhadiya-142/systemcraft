import { z } from 'zod';
import { AI_EFFORTS, aiEffortSchema, effortRoutesOverrideSchema } from './llm.js';

// Module 07 ADM-01 (CONTRACTS §12.3): the settings registry. Each key has a schema, a code default, code
// bounds and a tier; a few take their default from an environment variable. Settings never hold a secret, a
// URL or a host mapping (ADM-FR-08), and none changes a number the engine produces (ADM-NFR-07). Each
// consumer module adds its keys here in its own contract change.

export type SettingTier = 'platform' | 'workspace';

/** Where an effective value came from (`env` is P-07-02). */
export const settingSourceSchema = z.enum(['code', 'env', 'platform', 'workspace', 'override']);
export type SettingSource = z.infer<typeof settingSourceSchema>;

export const settingBoundsSchema = z.strictObject({
  min: z.number().optional(),
  max: z.number().optional(),
  allowed: z.array(z.string()).optional(),
});
export type SettingBounds = z.infer<typeof settingBoundsSchema>;

/** The part of the environment the registry reads: the deployment and the variables that set defaults. */
export interface SettingsEnv {
  appEnv: 'local' | 'preview' | 'crest';
  vars: Readonly<Record<string, string | undefined>>;
}

interface SettingDef<T> {
  tier: SettingTier;
  schema: z.ZodType<T>;
  /** The code default; a function when the deployment narrows it (`auth.signup`). */
  default: (env: SettingsEnv) => T;
  bounds: (env: SettingsEnv) => SettingBounds;
  /** An environment variable whose value replaces the code default (UR-1). */
  envDefault?: { variable: string; parse: (raw: string) => T | undefined };
  /** False for values tenants must not see (model names, A§2.2). */
  visibleToWorkspaces: boolean;
  description: string;
  /** The module that reads it. */
  readBy: string;
}

const constant =
  <T>(value: T) =>
  () =>
    value;

const intDef = (
  tier: SettingTier,
  fallback: number,
  min: number,
  max: number,
  extra: Pick<SettingDef<number>, 'description' | 'readBy'> & { envVariable?: string },
): SettingDef<number> => ({
  tier,
  schema: z.number().int().min(min).max(max),
  default: constant(fallback),
  bounds: constant({ min, max }),
  envDefault: extra.envVariable
    ? {
        variable: extra.envVariable,
        parse: (raw) => {
          const value = Number(raw);
          return Number.isInteger(value) ? value : undefined;
        },
      }
    : undefined,
  visibleToWorkspaces: true,
  description: extra.description,
  readBy: extra.readBy,
});

const enumDef = <const T extends readonly [string, ...string[]]>(
  tier: SettingTier,
  values: T,
  fallback: (env: SettingsEnv) => T[number],
  allowed: (env: SettingsEnv) => readonly T[number][],
  extra: Pick<SettingDef<T[number]>, 'description' | 'readBy'>,
): SettingDef<T[number]> => ({
  tier,
  schema: z.enum(values),
  default: fallback,
  bounds: (env) => ({ allowed: [...allowed(env)] }),
  visibleToWorkspaces: true,
  ...extra,
});

export const PROFILE_IDS = ['fast', 'design', 'explain', 'critic'] as const;

/** `LLM_MODEL_ROUTES`' shape (the canonical route schema of schemas/llm.ts). */
export const routesOverrideSchema = effortRoutesOverrideSchema;
export type RoutesOverride = z.infer<typeof routesOverrideSchema>;

const parseRoutes = (raw: string): RoutesOverride | undefined => {
  try {
    const parsed = routesOverrideSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
};

const ALL_SIGNUP = ['open', 'invite_or_code', 'invite_only'] as const;

/** Attempt deadlines per job kind (ARCHITECTURE §7.4, §10.8), pinned into each job at creation. */
const jobDuration = (fallback: number) =>
  intDef('platform', fallback, 10, 300, {
    description: 'Attempt deadline in seconds; pinned into each job when it is created',
    readBy: '08 Jobs',
  });

export const SETTINGS = {
  'auth.signup': enumDef(
    'platform',
    ALL_SIGNUP,
    // D-46: email and password only, on every deployment; an administrator may still require an
    // invitation or the team access code.
    constant('open'),
    constant(ALL_SIGNUP),
    { description: 'Who may create an account (open by default, D-46)', readBy: '06 Accounts' },
  ),
  'auth.sessionHours': intDef('platform', 12, 1, 24, {
    description: 'Absolute session lifetime in hours',
    readBy: '06 Accounts',
  }),
  'auth.passwordMinLength': intDef('platform', 10, 10, 64, {
    description: 'Minimum password length (never below the code floor of 10)',
    readBy: '06 Accounts',
  }),
  'limits.apiPerUserPerMin': intDef('platform', 300, 60, 1200, {
    description: 'General API requests per user per minute (GD-16)',
    readBy: '06 Accounts',
    envVariable: 'RATE_LIMIT_API_PER_MIN',
  }),
  'limits.aiJobsPerUserPer10Min': intDef('platform', 10, 1, 30, {
    description: 'AI jobs per user per 10 minutes',
    readBy: '06 Accounts',
    envVariable: 'RATE_LIMIT_AI_JOBS',
  }),
  'limits.aiJobsPerWorkspacePer10Min': intDef('platform', 30, 1, 300, {
    description: 'AI jobs per workspace per 10 minutes',
    readBy: '06 Accounts',
  }),
  // Browser values, sent to the web app through `GET /api/meta` (module 04 P-6, adopted).
  'editor.autosaveIdleMs': intDef('platform', 2000, 500, 10_000, {
    description: 'Idle time after the last edit before the editor saves',
    readBy: '04 Editor',
  }),
  'editor.recentProjects': intDef('platform', 8, 3, 20, {
    description: 'Recent projects listed in the project menu',
    readBy: '04 Editor',
  }),
  'preview.typingDebounceMs': intDef('platform', 50, 0, 250, {
    description: 'Delay before a typed value is sent to the preview engine; a commit flushes it',
    readBy: '05 Results',
  }),
  'jobs.draft.maxDurationSec': jobDuration(120),
  'jobs.architect.maxDurationSec': jobDuration(60),
  'jobs.review.maxDurationSec': jobDuration(45),
  'jobs.advise.maxDurationSec': jobDuration(30),
  'jobs.report.maxDurationSec': jobDuration(30),
  'jobs.alternatives.maxDurationSec': jobDuration(10),
  'ai.routes': {
    tier: 'platform',
    schema: routesOverrideSchema,
    default: constant({}),
    bounds: constant({}),
    envDefault: { variable: 'LLM_MODEL_ROUTES', parse: parseRoutes },
    visibleToWorkspaces: false,
    description:
      'Model per task profile, merged over the provider preset; listed and rated models only (writes: ADM-05)',
    readBy: '09 AI gateway',
  } satisfies SettingDef<RoutesOverride>,
  'ai.effort': {
    tier: 'workspace',
    schema: aiEffortSchema,
    default: constant('medium' as const),
    bounds: constant({ allowed: [...AI_EFFORTS] }),
    visibleToWorkspaces: true,
    description: "Default AI effort for this workspace's AI jobs",
    readBy: '09 AI gateway',
  } satisfies SettingDef<'low' | 'medium' | 'high' | 'advanced'>,
  'ai.maxEffort': {
    tier: 'platform',
    schema: aiEffortSchema,
    default: (env) => (env.appEnv === 'crest' ? ('high' as const) : ('advanced' as const)),
    bounds: constant({ allowed: [...AI_EFFORTS] }),
    visibleToWorkspaces: true,
    description: 'Highest AI effort any job may use',
    readBy: '09 AI gateway',
  } satisfies SettingDef<'low' | 'medium' | 'high' | 'advanced'>,
  'workspace.defaultInviteRole': enumDef(
    'workspace',
    ['editor', 'viewer'] as const,
    () => 'editor',
    () => ['editor', 'viewer'],
    { description: 'The role pre-selected when creating an invitation', readBy: '06 Accounts' },
  ),
} as const;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValues = {
  [K in SettingKey]: (typeof SETTINGS)[K] extends SettingDef<infer T> ? T : never;
};

export const SETTING_KEYS = Object.keys(SETTINGS) as SettingKey[];

export const isSettingKey = (key: string): key is SettingKey => Object.hasOwn(SETTINGS, key);

export interface EffectiveSettings {
  values: SettingValues;
  source: Record<SettingKey, SettingSource>;
  bounds: Record<SettingKey, SettingBounds>;
}

/** Stored values by layer; anything a layer holds that fails its key's schema is ignored, never applied. */
export interface SettingLayers {
  platform: Readonly<Record<string, unknown>>;
  workspace?: Readonly<Record<string, unknown>>;
  /** Per-workspace quota overrides set by a platform administrator (ADM-06). */
  overrides?: Readonly<Record<string, unknown>>;
}

/** Clamps a value into its bounds; a disallowed enum value falls back to the (narrowed) default. */
function clamp<T>(def: SettingDef<T>, value: T, env: SettingsEnv): T {
  const bounds = def.bounds(env);
  if (typeof value === 'number') {
    const low = bounds.min ?? -Infinity;
    const high = bounds.max ?? Infinity;
    const clamped = Math.min(high, Math.max(low, value));
    const parsed = def.schema.safeParse(clamped);
    return parsed.success ? parsed.data : def.default(env);
  }
  if (typeof value === 'string' && bounds.allowed && !bounds.allowed.includes(value)) {
    return def.default(env);
  }
  return value;
}

function resolveOne<T>(
  def: SettingDef<T>,
  key: string,
  layers: SettingLayers,
  env: SettingsEnv,
): { value: T; source: SettingSource } {
  const candidates: [SettingSource, unknown][] = [];
  if (def.tier === 'workspace' && layers.workspace && Object.hasOwn(layers.workspace, key)) {
    candidates.push(['workspace', layers.workspace[key]]);
  }
  if (def.tier === 'platform' && layers.overrides && Object.hasOwn(layers.overrides, key)) {
    candidates.push(['override', layers.overrides[key]]);
  }
  if (Object.hasOwn(layers.platform, key)) candidates.push(['platform', layers.platform[key]]);
  for (const [source, raw] of candidates) {
    const parsed = def.schema.safeParse(raw);
    if (parsed.success) return { value: clamp(def, parsed.data, env), source };
  }
  const raw = def.envDefault ? env.vars[def.envDefault.variable] : undefined;
  if (def.envDefault && raw !== undefined && raw !== '') {
    const value = def.envDefault.parse(raw);
    if (value !== undefined && def.schema.safeParse(value).success) {
      return { value: clamp(def, value, env), source: 'env' };
    }
  }
  return { value: def.default(env), source: 'code' };
}

/**
 * ADM-FR-02: `clamp(workspace ?? override ?? platform ?? environment default ?? code default, bounds)`.
 * Pure, so every request and job resolves the same way and the rules are property-tested.
 */
export function resolveSettings(layers: SettingLayers, env: SettingsEnv): EffectiveSettings {
  const values: Record<string, unknown> = {};
  const source: Record<string, SettingSource> = {};
  const bounds: Record<string, SettingBounds> = {};
  for (const key of SETTING_KEYS) {
    const def: SettingDef<unknown> = SETTINGS[key];
    const resolved = resolveOne(def, key, layers, env);
    values[key] = resolved.value;
    source[key] = resolved.source;
    bounds[key] = def.bounds(env);
  }
  return {
    values: values as SettingValues,
    source: source as Record<SettingKey, SettingSource>,
    bounds: bounds as Record<SettingKey, SettingBounds>,
  };
}

export interface SettingProblem {
  key: string;
  message: string;
  bounds?: SettingBounds;
}

/**
 * ADM-FR-04: a write names only keys of its tier, each with a value its schema accepts and inside its
 * bounds; `null` clears a stored value. Anything else is `422 E_SETTING_INVALID` naming the key and bounds.
 */
export function validateSettingsPatch(
  tier: SettingTier,
  patch: Readonly<Record<string, unknown>>,
  env: SettingsEnv,
): { ok: true; values: Record<string, unknown> } | { ok: false; problems: SettingProblem[] } {
  const problems: SettingProblem[] = [];
  const values: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(patch)) {
    if (!isSettingKey(key)) {
      problems.push({ key, message: 'Unknown setting' });
      continue;
    }
    const def: SettingDef<unknown> = SETTINGS[key];
    const bounds = def.bounds(env);
    if (def.tier !== tier) {
      problems.push({ key, message: `A ${def.tier} setting cannot be set here`, bounds });
      continue;
    }
    if (raw === null) {
      values[key] = null;
      continue;
    }
    const parsed = def.schema.safeParse(raw);
    if (!parsed.success) {
      problems.push({ key, message: parsed.error.issues[0]?.message ?? 'Invalid value', bounds });
      continue;
    }
    if (clamp(def, parsed.data, env) !== parsed.data) {
      problems.push({ key, message: 'Outside the allowed values', bounds });
      continue;
    }
    values[key] = parsed.data;
  }
  return problems.length ? { ok: false, problems } : { ok: true, values };
}

/** The keys a workspace member may read through `GET /api/workspaces/:id/settings`. */
export const workspaceVisibleKeys = (): SettingKey[] =>
  SETTING_KEYS.filter((key) => SETTINGS[key].visibleToWorkspaces);

export const effectiveSettingsResponseSchema = z
  .strictObject({
    values: z.record(z.string(), z.unknown()),
    source: z.record(z.string(), settingSourceSchema),
    bounds: z.record(z.string(), settingBoundsSchema),
  })
  .meta({ id: 'EffectiveSettings' });
export type EffectiveSettingsResponse = z.infer<typeof effectiveSettingsResponseSchema>;

export const patchSettingsRequestSchema = z
  .strictObject({
    patch: z.record(z.string(), z.unknown()),
    reason: z.string().trim().max(500).optional(),
  })
  .meta({ id: 'PatchSettingsRequest' });
