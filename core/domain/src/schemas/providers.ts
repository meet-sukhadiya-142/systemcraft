import { z } from 'zod';
import { aiEffortSchema } from './llm.js';
import { aiCheckSchema } from './platform.js';

// CONTRACTS §12.3 (D-44, as built under D-50): a workspace's own AI provider key. Owners and admins pick a
// provider type and paste its key; the endpoint comes from the provider type (OpenAI) or from the deployment
// (the Crest gateway), so no user ever enters an address. Keys are write-only: no shape here carries a key,
// its ciphertext, an endpoint or a model name.

export const AI_PROVIDER_IDS = ['crest', 'openai'] as const;
export const aiProviderIdSchema = z.enum(AI_PROVIDER_IDS).meta({ id: 'AiProviderId' });
export type AiProviderId = z.infer<typeof aiProviderIdSchema>;

/** `platform`: the deployment's own AI (simulated, or the operator's key); otherwise the workspace's key. */
export const aiProviderChoiceSchema = z
  .enum(['platform', ...AI_PROVIDER_IDS])
  .meta({ id: 'AiProviderChoice' });
export type AiProviderChoice = z.infer<typeof aiProviderChoiceSchema>;

/** API keys: 20–512 printable characters with no spaces (CONTRACTS §12.5). */
export const PROVIDER_KEY_MIN = 20;
export const PROVIDER_KEY_MAX = 512;

export const providerKeySummarySchema = z
  .object({
    id: z.string(),
    provider: aiProviderIdSchema,
    /** The key's last four characters, the only part ever shown again. */
    last4: z.string().length(4),
    /** `unchecked`: saved without a test ("Save"); jobs may use it, and the first rejection marks it invalid. */
    status: z.enum(['valid', 'invalid', 'unchecked']),
    /** The AI levels the last check found usable with this key. */
    efforts: z.array(aiEffortSchema),
    /** ISO 8601 UTC. */
    checkedAt: z.string(),
    createdBy: z.string().nullable(),
    updatedAt: z.string(),
    lastUsedAt: z.string().nullable(),
  })
  .strict()
  .meta({ id: 'ProviderKeySummary' });
export type ProviderKeySummary = z.infer<typeof providerKeySummarySchema>;

export const aiProviderStateSchema = z
  .object({
    /** Every member sees the active choice and whether AI jobs can run. */
    active: aiProviderChoiceSchema,
    aiAvailable: z.boolean(),
    /** How the active choice answers: `live` calls a provider, `simulated` replays recorded answers. */
    mode: z.enum(['live', 'simulated']),
    /** The AI levels the active choice can run (the platform's discovery, or the key's last check). */
    efforts: z.array(aiEffortSchema),
    /** Whether the caller may change the provider (owners and admins). */
    canManage: z.boolean(),
    /** Owners and admins only: each provider type, whether this deployment offers it, and its key. */
    providers: z
      .array(
        z
          .object({
            provider: aiProviderIdSchema,
            offered: z.boolean(),
            key: providerKeySummarySchema.nullable(),
          })
          .strict(),
      )
      .optional(),
  })
  .strict()
  .meta({ id: 'AiProviderState' });
export type AiProviderState = z.infer<typeof aiProviderStateSchema>;

export const saveProviderKeyRequestSchema = z
  .object({
    apiKey: z
      .string()
      .min(PROVIDER_KEY_MIN, `An API key has at least ${PROVIDER_KEY_MIN} characters.`)
      .max(PROVIDER_KEY_MAX, `An API key has at most ${PROVIDER_KEY_MAX} characters.`)
      .regex(/^[\x21-\x7e]+$/, 'An API key has no spaces or line breaks.'),
    /** False saves the key without contacting the provider ("Save"); the default tests it first ("Save & test"). */
    test: z.boolean().optional(),
  })
  .strict()
  .meta({ id: 'SaveProviderKeyRequest' });
export type SaveProviderKeyRequest = z.infer<typeof saveProviderKeyRequestSchema>;

export const setAiProviderRequestSchema = z
  .object({ active: aiProviderChoiceSchema })
  .strict()
  .meta({ id: 'SetAiProviderRequest' });
export type SetAiProviderRequest = z.infer<typeof setAiProviderRequestSchema>;

/** A saved or re-checked key: its summary, the free model-list check and the workspace's new state. */
export const providerKeyResultSchema = z
  .object({
    key: providerKeySummarySchema,
    /** Null when the key was saved without a test. */
    check: aiCheckSchema.nullable(),
    state: aiProviderStateSchema,
  })
  .strict()
  .meta({ id: 'ProviderKeyResult' });
export type ProviderKeyResult = z.infer<typeof providerKeyResultSchema>;
