import type { Route, Routes } from './routes.js';

// The one provider configuration (UR-1). Every provider speaks the OpenAI API under `<origin>/v1`; only these
// values differ. A preset supplies the non-secret defaults so switching provider is a one-line change.

export const PRESET_NAMES = ['crest', 'openai'] as const;
export type PresetName = (typeof PRESET_NAMES)[number];
export type TokenParam = 'max_tokens' | 'max_completion_tokens';

interface Preset {
  /** Null: the origin is confidential and must come from `LLM_BASE_URL`. */
  baseUrl: string | null;
  tokenParam: TokenParam;
  routes: Routes;
}

const route = (primary: string, reasoningEffort?: Route['reasoningEffort']): Route => ({
  primary,
  fallback: null,
  ...(reasoningEffort ? { reasoningEffort } : {}),
});

/** Defaults per provider type: ARCHITECTURE §2.2 routes, module 09 §2.3 token parameter. */
export const PRESETS: Record<PresetName, Preset> = {
  crest: {
    baseUrl: null,
    tokenParam: 'max_tokens',
    routes: {
      fast: route('Hack-C-haiku-5-5'),
      design: route('Hack-C-sonnet-5-5'),
      explain: route('Hack-C-sonnet-5-5'),
      critic: route('Hack-C-opus-5-5'),
    },
  },
  openai: {
    baseUrl: 'https://api.openai.com',
    tokenParam: 'max_completion_tokens',
    routes: {
      fast: route('gpt-6-luna'),
      design: route('gpt-6.2-sol'),
      explain: route('gpt-6.2-sol'),
      critic: route('gpt-6.3-astra', 'medium'),
    },
  },
};

export interface ProviderConfig {
  preset: PresetName;
  /** HTTPS origin: no path, no trailing slash, no `/v1`. Never logged or sent to the browser. */
  baseUrl: string;
  apiKey: string;
  tokenParam: TokenParam;
  routes: Routes;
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
  routes?: Partial<Routes>;
}

/** The preset's values with any explicit `LLM_*` value on top. */
export function presetDefaults(preset: PresetName, overrides: ProviderOverrides = {}) {
  const defaults = PRESETS[preset];
  return {
    baseUrl: overrides.baseUrl ?? defaults.baseUrl,
    tokenParam: overrides.tokenParam ?? defaults.tokenParam,
    routes: { ...defaults.routes, ...overrides.routes } as Routes,
  };
}

/** The SDK base URL: exactly one `/v1`. Administrative paths stay relative to the origin. */
export const sdkBaseUrl = (origin: string): string => `${origin}/v1`;
