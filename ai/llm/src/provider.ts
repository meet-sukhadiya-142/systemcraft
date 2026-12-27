import { AI_EFFORTS } from '@systemcraft/domain';
import {
  type EffortRoutes,
  type EffortRoutesOverride,
  PROFILES,
  type Route,
  type Routes,
} from './routes.js';

// The one provider configuration (UR-1). Every provider speaks the OpenAI API under `<origin>/v1`; only these
// values differ. A preset supplies the non-secret defaults so switching provider is a one-line change.

export const PRESET_NAMES = ['crest', 'openai'] as const;
export type PresetName = (typeof PRESET_NAMES)[number];
export type TokenParam = 'max_tokens' | 'max_completion_tokens';

interface Preset {
  /** Null: the origin is confidential and must come from `LLM_BASE_URL`. */
  baseUrl: string | null;
  tokenParam: TokenParam;
  /** Route per task profile per AI effort; `medium` is the pre-effort route set, unchanged. */
  efforts: EffortRoutes;
}

const route = (
  primary: string,
  options: Pick<Route, 'reasoningEffort' | 'output' | 'outputCapFactor'> = {},
): Route => ({ primary, fallback: null, ...options });

/**
 * Claude 5.5 models think before they answer, and their thinking counts towards `max_tokens`. The task caps are for the
 * answer itself, so every Claude route gets several times that (errata 2026-12-27). Only what is used is paid for.
 */
const claude = (primary: string, outputCapFactor = 3): Route => route(primary, { outputCapFactor });

const efforts = (low: Routes, medium: Routes, high: Routes, advanced: Routes): EffortRoutes => ({
  low,
  medium,
  high,
  advanced,
});

/** Defaults per provider type: ARCHITECTURE §2.2 routes, module 09 §2.3 token parameter. */
export const PRESETS: Record<PresetName, Preset> = {
  crest: {
    baseUrl: null,
    tokenParam: 'max_tokens',
    efforts: efforts(
      {
        fast: claude('Hack-C-haiku-5-5', 4),
        design: claude('Hack-C-sonnet-5-5'),
        explain: claude('Hack-C-haiku-5-5'),
        // A low review costs a fraction of one on opus. It shares its model with the generator (errata 2026-12-27).
        critic: claude('Hack-C-sonnet-5-5'),
      },
      {
        fast: claude('Hack-C-haiku-5-5', 4),
        design: claude('Hack-C-sonnet-5-5'),
        explain: claude('Hack-C-sonnet-5-5'),
        critic: claude('Hack-C-opus-5-5'),
      },
      {
        fast: claude('Hack-C-haiku-5-5', 4),
        design: claude('Hack-C-opus-5-5'),
        explain: claude('Hack-C-sonnet-5-5'),
        critic: claude('Hack-C-opus-5-5'),
      },
      {
        fast: claude('Hack-C-haiku-5-5', 4),
        design: claude('Hack-C-fable-5-2'),
        explain: claude('Hack-C-opus-5-5'),
        critic: claude('Hack-C-fable-5-2'),
      },
    ),
  },
  openai: {
    baseUrl: 'https://api.openai.com',
    tokenParam: 'max_completion_tokens',
    efforts: efforts(
      {
        fast: route('gpt-6-luna'),
        design: route('gpt-6.2-sol'),
        explain: route('gpt-6-luna', { outputCapFactor: 2 }),
        critic: route('gpt-6.3-astra', { reasoningEffort: 'low' }),
      },
      {
        fast: route('gpt-6-luna'),
        design: route('gpt-6.2-sol'),
        explain: route('gpt-6.2-sol'),
        critic: route('gpt-6.3-astra', { reasoningEffort: 'medium' }),
      },
      {
        fast: route('gpt-6-luna'),
        design: route('gpt-6.3-astra', { reasoningEffort: 'low', outputCapFactor: 1.5 }),
        explain: route('gpt-6.2-sol'),
        critic: route('gpt-6.3-astra', { reasoningEffort: 'medium' }),
      },
      {
        fast: route('gpt-6.1-terra'),
        design: route('gpt-6.3-astra', { reasoningEffort: 'medium', outputCapFactor: 2 }),
        explain: route('gpt-6.3-astra', { reasoningEffort: 'low', outputCapFactor: 1.5 }),
        critic: route('gpt-6.3-astra', { reasoningEffort: 'high', outputCapFactor: 2 }),
      },
    ),
  },
};

export interface ProviderConfig {
  preset: PresetName;
  /** HTTPS origin: no path, no trailing slash, no `/v1`. Never logged or sent to the browser. */
  baseUrl: string;
  apiKey: string;
  tokenParam: TokenParam;
  efforts: EffortRoutes;
  /** Extra PEM files trusted on top of Node's root certificates. */
  caFiles: string[];
  /** `GET /v1/models` timeout (`LLM_CHECK_TIMEOUT_SEC`). */
  checkTimeoutMs: number;
  /** Per-attempt chat timeout (platform setting `llm.requestTimeoutSec`, 60 s). */
  requestTimeoutMs: number;
}

export interface ProviderOverrides {
  baseUrl?: string;
  tokenParam?: TokenParam;
  routes?: EffortRoutesOverride;
}

/**
 * The preset's values with any explicit `LLM_*` value on top. Flat profile keys of the override land on
 * `medium` (the pre-effort shape); an effort key overrides that effort's routes per profile, so `medium`
 * wins a profile named by both.
 */
export function presetDefaults(preset: PresetName, overrides: ProviderOverrides = {}) {
  const defaults = PRESETS[preset];
  const routes = { ...defaults.efforts };
  for (const effort of AI_EFFORTS) routes[effort] = { ...defaults.efforts[effort] };
  const override = overrides.routes;
  if (override) {
    for (const profile of PROFILES) {
      if (override[profile]) routes.medium[profile] = override[profile]!;
    }
    for (const effort of AI_EFFORTS) {
      const perEffort = override[effort];
      if (!perEffort) continue;
      for (const profile of PROFILES) {
        if (perEffort[profile]) routes[effort][profile] = perEffort[profile]!;
      }
    }
  }
  return {
    baseUrl: overrides.baseUrl ?? defaults.baseUrl,
    tokenParam: overrides.tokenParam ?? defaults.tokenParam,
    efforts: routes,
  };
}

/** The SDK base URL: exactly one `/v1`. Administrative paths stay relative to the origin. */
export const sdkBaseUrl = (origin: string): string => `${origin}/v1`;
