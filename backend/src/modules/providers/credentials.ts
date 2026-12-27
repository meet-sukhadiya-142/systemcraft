import { schema, type Executor, withTenant } from '@systemcraft/db';
import {
  AI_EFFORTS,
  AI_PROVIDER_IDS,
  type AiCheck,
  type AiEffort,
  aiEffortSchema,
  type AiProviderChoice,
  type AiProviderId,
  type AiProviderState,
  AppError,
  type ProviderKeySummary,
  type Role,
} from '@systemcraft/domain';
import {
  checkConnection,
  type CheckResult,
  type EffortRoutes,
  type FailureReason,
  type LlmTransport,
  liveTransport,
  PRESETS,
  presetDefaults,
  PROFILES,
  type ProviderConfig,
  RATES_CARD,
  type RatesCard,
} from '@systemcraft/llm';
import { existsSync } from 'node:fs';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { paths } from '#core/config/paths.js';
import type { ModuleContext } from '#core/http/context.js';
import { newId } from '#core/ids.js';
import { SlidingWindow } from '#core/security/rate-limit.js';
import { openKey, sealKey } from './seal.js';

// Module 09 KEY-02/KEY-03 (PLATFORM §13.5, D-44 as built under D-50). A workspace owner or admin picks a provider
// type and pastes its key; the endpoint is the type's (OpenAI) or the deployment's (the Crest gateway), never a
// user's. A key is checked against the endpoint's free model list before it is stored, sealed at rest, decrypted
// only for a job's calls, and never returned, logged or sent to the browser.

const { providerCredentials, workspaces } = schema;

/** PLATFORM §13.5 "Key check": 10 s, and at most 5 checks per workspace per 10 minutes. */
const CHECK_TIMEOUT_MS = 10_000;
const CHECKS_PER_WINDOW = 5;
const CHECK_WINDOW_MS = 10 * 60 * 1000;

/**
 * Spend on a workspace key is the workspace's own: the app-side cap is the accepted bound source (P-1), so its
 * calls are reserved and bounded like any other, outside the team budget.
 */
const WORKSPACE_RATES: RatesCard = {
  ...RATES_CARD,
  appCap: {
    source:
      'D-50: a workspace key is paid by its workspace; each call is reserved at the card rates',
    confirmedAt: '2026-12-26',
  },
};

type CredentialRow = typeof providerCredentials.$inferSelect;

export interface ProviderKeysOptions {
  /** The model-list check; tests pass a stand-in so no network is used. */
  check?: (provider: ProviderConfig) => Promise<CheckResult>;
  /** The live transport factory; tests pass a stand-in. */
  transport?: (provider: ProviderConfig, rates: RatesCard) => LlmTransport;
  now?: () => number;
  /** The Crest gateway CA file; default the committed copy, null for none. */
  crestCa?: string | null;
}

export interface KeyPin {
  keySource: 'platform' | 'workspace';
  credentialId: string | null;
}

export type JobTransport =
  | { ok: true; transport: LlmTransport }
  | { ok: false; code: 'E_PROVIDER_KEY_REVOKED' | 'E_PROVIDER_KEY_INVALID'; message: string };

const canManage = (role: Role) => role === 'owner' || role === 'admin';

const MESSAGES: Record<FailureReason, string> = {
  auth: 'The provider rejected this key. Check that it is a current key for this provider.',
  rate_limited:
    'The provider is rate limiting this key or its account is out of credit. Try again later, or check the account.',
  timeout: 'The provider did not answer within 10 seconds. Try again in a moment.',
  connect: 'The server could not reach the provider. Check the server’s network, VPN or proxy.',
  tls: 'The server does not trust the provider’s certificate. An operator must add its CA (PROVIDER_CA_BUNDLE).',
  http: 'The provider answered with an unexpected error. Try again in a moment.',
  config: 'The server’s CA bundle for AI providers cannot be read (PROVIDER_CA_BUNDLE).',
};

function summaryOf(row: CredentialRow): ProviderKeySummary {
  return {
    id: row.id,
    provider: row.provider as AiProviderId,
    last4: row.last4,
    status:
      row.status === 'invalid' ? 'invalid' : row.status === 'unchecked' ? 'unchecked' : 'valid',
    efforts: row.efforts.filter((e): e is AiEffort => aiEffortSchema.safeParse(e).success),
    checkedAt: row.checkedAt.toISOString(),
    createdBy: row.createdBy,
    updatedAt: row.updatedAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  };
}

/**
 * The preset's routes with the models the last check found. Everything else a route says (its output cap, its reasoning
 * effort) is the code's, so a key that was saved before a change of those does not keep the old ones.
 */
export function routesOf(row: Pick<CredentialRow, 'provider' | 'routes'>): EffortRoutes {
  const preset = PRESETS[row.provider as AiProviderId].efforts;
  const stored = effortModels.safeParse(row.routes);
  if (!stored.success) return preset;
  return Object.fromEntries(
    AI_EFFORTS.map((effort) => [
      effort,
      Object.fromEntries(
        PROFILES.map((profile) => {
          const models = stored.data[effort]?.[profile];
          const route = preset[effort][profile];
          return [profile, models ? { ...route, ...models } : route];
        }),
      ),
    ]),
  ) as EffortRoutes;
}
const effortModels = z.record(
  z.string(),
  z
    .record(
      z.string(),
      z.object({ primary: z.string().nullable(), fallback: z.string().nullable() }).optional(),
    )
    .optional(),
);

export function createProviderKeys(ctx: ModuleContext, options: ProviderKeysOptions = {}) {
  const env = ctx.env;
  const check = options.check ?? checkConnection;
  const makeTransport =
    options.transport ??
    ((provider: ProviderConfig, rates: RatesCard) =>
      liveTransport({ provider, appEnv: env.appEnv, rates }));
  const limiter = new SlidingWindow(CHECKS_PER_WINDOW, CHECK_WINDOW_MS, options.now);
  const crestCa =
    options.crestCa === undefined
      ? existsSync(paths.crestCa)
        ? paths.crestCa
        : null
      : options.crestCa;
  const db = () => {
    if (!ctx.db) throw new AppError('E_UNAVAILABLE', 'The database is not configured.');
    return ctx.db.db;
  };

  /** The endpoint a provider type uses on this deployment; null where it is not offered. */
  const endpointOf = (provider: AiProviderId): string | null =>
    provider === 'openai' ? PRESETS.openai.baseUrl : (env.providerKeys.crestBaseUrl ?? null);

  const offered = (provider: AiProviderId) => endpointOf(provider) !== null;

  function providerConfig(
    provider: AiProviderId,
    endpoint: string,
    apiKey: string,
    efforts?: EffortRoutes,
  ): ProviderConfig {
    const defaults = presetDefaults(provider);
    return {
      preset: provider,
      baseUrl: endpoint,
      apiKey,
      tokenParam: defaults.tokenParam,
      efforts: efforts ?? defaults.efforts,
      // The gateway uses the organisers' own CA: trust the committed copy for Crest only (D-50).
      caFiles:
        provider === 'crest' && crestCa && !env.providerKeys.caFiles.includes(crestCa)
          ? [...env.providerKeys.caFiles, crestCa]
          : env.providerKeys.caFiles,
      checkTimeoutMs: CHECK_TIMEOUT_MS,
      requestTimeoutMs: 60_000,
    };
  }

  const binding = (row: Pick<CredentialRow, 'workspaceId' | 'id' | 'provider' | 'endpoint'>) => ({
    workspaceId: row.workspaceId,
    credentialId: row.id,
    provider: row.provider,
    endpoint: row.endpoint,
  });

  /** Opens a row under the KEK it was sealed with (the active one, or the SESSION_SECRET-derived one). */
  const open = (row: CredentialRow) => {
    const kek = Object.hasOwn(env.providerKeys.keks, row.kekId)
      ? env.providerKeys.keks[row.kekId]
      : undefined;
    return kek
      ? openKey(kek, binding(row), { ciphertext: row.ciphertext, nonce: row.nonce })
      : null;
  };

  function rateLimit(workspaceId: string) {
    const retry = limiter.retryAfter(workspaceId);
    if (retry > 0) {
      throw new AppError(
        'E_RATE_LIMITED',
        `Too many key checks for this workspace; retry in ${retry} s.`,
        { details: [{ retryAfterSec: retry }] },
      );
    }
    limiter.hit(workspaceId);
  }

  function aiCheckOf(result: CheckResult): AiCheck {
    const checkedAt = new Date().toISOString();
    if (!result.ok) {
      return {
        mode: 'live',
        ok: false,
        checkedAt,
        latencyMs: result.latencyMs,
        modelsListed: null,
        routesVerified: false,
        efforts: [],
        missingModels: 0,
        reason: result.reason,
        message: MESSAGES[result.reason],
      };
    }
    const usable = result.available.length > 0;
    return {
      mode: 'live',
      ok: usable,
      checkedAt,
      latencyMs: result.latencyMs,
      modelsListed: result.models.length,
      routesVerified: result.verified,
      efforts: result.available,
      missingModels: result.missing.length,
      reason: usable ? null : 'models_unavailable',
      message: !usable
        ? 'The key works, but this account cannot use the models SystemCraft needs.'
        : result.verified
          ? 'The provider accepted the key and every AI level is available.'
          : 'The provider accepted the key; some AI levels are limited because their models are not available to this account.',
    };
  }

  /** A failed check as the API error the routes answer with (nothing is stored). */
  function checkError(result: CheckResult): AppError {
    if (result.ok) {
      return new AppError(
        'E_PROVIDER_KEY_INVALID',
        'The key works, but this account cannot use the models SystemCraft needs.',
        { details: [{ field: '/apiKey', reason: 'models_unavailable' }] },
      );
    }
    if (result.reason === 'auth') {
      return new AppError('E_PROVIDER_KEY_INVALID', MESSAGES.auth, {
        details: [{ field: '/apiKey', reason: 'rejected' }],
      });
    }
    return new AppError('E_PROVIDER_UNREACHABLE', MESSAGES[result.reason], {
      details: [{ reason: result.reason }],
    });
  }

  async function rows(tx: Executor, workspaceId: string): Promise<CredentialRow[]> {
    return tx
      .select()
      .from(providerCredentials)
      .where(eq(providerCredentials.workspaceId, workspaceId));
  }

  async function activeOf(tx: Executor, workspaceId: string): Promise<AiProviderChoice> {
    const [row] = await tx
      .select({ aiProvider: workspaces.aiProvider })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId));
    const value = row?.aiProvider;
    return value === 'crest' || value === 'openai' ? value : 'platform';
  }

  /** CONTRACTS §12.3 `AiProviderState` for one workspace and the caller's role. */
  async function state(tx: Executor, workspaceId: string, role: Role): Promise<AiProviderState> {
    const active = await activeOf(tx, workspaceId);
    const creds = await rows(tx, workspaceId);
    const keyOf = (provider: AiProviderId) => creds.find((r) => r.provider === provider) ?? null;
    const platformLive = env.llm.transport === 'direct';
    let mode: AiProviderState['mode'];
    let efforts: AiEffort[];
    let aiAvailable: boolean;
    if (active === 'platform') {
      mode = platformLive ? 'live' : 'simulated';
      efforts = platformLive ? (ctx.ai.efforts() ?? []) : [...AI_EFFORTS];
      aiAvailable = true;
    } else {
      const key = keyOf(active);
      mode = 'live';
      // An untested key may be used; its first rejection marks it invalid.
      aiAvailable = Boolean(key) && key!.status !== 'invalid';
      efforts = key && aiAvailable ? summaryOf(key).efforts : [];
    }
    const manage = canManage(role);
    return {
      active,
      aiAvailable,
      mode,
      efforts,
      canManage: manage,
      ...(manage
        ? {
            providers: AI_PROVIDER_IDS.map((provider) => {
              const key = keyOf(provider);
              return {
                provider,
                offered: offered(provider),
                key: key ? summaryOf(key) : null,
              };
            }),
          }
        : {}),
    };
  }

  function requireOffered(provider: AiProviderId): string {
    const endpoint = endpointOf(provider);
    if (!endpoint) {
      throw new AppError(
        'E_FEATURE_DISABLED',
        'The Crest gateway is not available on this deployment. Use an OpenAI key, or ask an operator to set CREST_GATEWAY_URL.',
      );
    }
    return endpoint;
  }

  /**
   * Seals and stores a key (replacing the previous one) and makes it the workspace's active provider. With
   * `test` (the default, "Save & test") the key is checked against the provider's model list first, and a
   * failed check stores nothing; without it ("Save") nothing is contacted and the key is `unchecked`.
   */
  async function save(input: {
    workspaceId: string;
    userId: string;
    provider: AiProviderId;
    apiKey: string;
    test?: boolean;
    /** Runs in the storing transaction (the audit event), so a rolled-back save leaves no trace. */
    after?: (tx: Executor, row: CredentialRow) => Promise<void>;
  }): Promise<{ row: CredentialRow; check: AiCheck | null }> {
    const endpoint = requireOffered(input.provider);
    let result: CheckResult | null = null;
    let outcome: AiCheck | null = null;
    if (input.test !== false) {
      rateLimit(input.workspaceId);
      result = await check(providerConfig(input.provider, endpoint, input.apiKey));
      outcome = aiCheckOf(result);
      if (!result.ok || !outcome.ok) throw checkError(result);
    }
    const tested = result?.ok ? result : null;

    const row = await withTenant(db(), input.workspaceId, async (tx) => {
      const [existing] = await tx
        .select({ id: providerCredentials.id, createdBy: providerCredentials.createdBy })
        .from(providerCredentials)
        .where(
          and(
            eq(providerCredentials.workspaceId, input.workspaceId),
            eq(providerCredentials.provider, input.provider),
          ),
        );
      const id = existing?.id ?? newId('pcr');
      const sealed = sealKey(
        env.providerKeys.kek,
        { workspaceId: input.workspaceId, credentialId: id, provider: input.provider, endpoint },
        input.apiKey,
      );
      const values = {
        endpoint,
        ciphertext: sealed.ciphertext,
        nonce: sealed.nonce,
        kekId: env.providerKeys.kekId,
        last4: input.apiKey.slice(-4),
        status: tested ? 'valid' : 'unchecked',
        routes: tested ? tested.routes : null,
        efforts: tested ? [...tested.available] : [...AI_EFFORTS],
        checkedAt: new Date(),
        updatedBy: input.userId,
        updatedAt: new Date(),
      };
      const [saved] = await tx
        .insert(providerCredentials)
        .values({
          id,
          workspaceId: input.workspaceId,
          provider: input.provider,
          createdBy: input.userId,
          ...values,
        })
        .onConflictDoUpdate({
          target: [providerCredentials.workspaceId, providerCredentials.provider],
          set: values,
        })
        .returning();
      await tx
        .update(workspaces)
        .set({ aiProvider: input.provider })
        .where(eq(workspaces.id, input.workspaceId));
      await input.after?.(tx, saved!);
      return saved!;
    });
    return { row, check: outcome };
  }

  /** Checks the stored key again; marks it `invalid` when the provider rejects it or it cannot be opened. */
  async function recheck(input: {
    workspaceId: string;
    userId: string;
    provider: AiProviderId;
    after?: (tx: Executor, row: CredentialRow) => Promise<void>;
  }): Promise<{ row: CredentialRow; check: AiCheck }> {
    const endpoint = requireOffered(input.provider);
    const [row] = await withTenant(db(), input.workspaceId, (tx) =>
      tx
        .select()
        .from(providerCredentials)
        .where(
          and(
            eq(providerCredentials.workspaceId, input.workspaceId),
            eq(providerCredentials.provider, input.provider),
          ),
        ),
    );
    if (!row) throw new AppError('E_NOT_FOUND', 'This workspace has no key for that provider.');
    rateLimit(input.workspaceId);
    const apiKey = row.endpoint === endpoint ? open(row) : null;
    let outcome: AiCheck;
    let result: CheckResult | null = null;
    if (apiKey === null) {
      outcome = {
        mode: 'live',
        ok: false,
        checkedAt: new Date().toISOString(),
        latencyMs: null,
        modelsListed: null,
        routesVerified: false,
        efforts: [],
        missingModels: 0,
        reason: 'unreadable',
        message:
          'The stored key can no longer be read (the server’s key or the provider address changed). Enter the key again.',
      };
    } else {
      result = await check(providerConfig(input.provider, endpoint, apiKey));
      outcome = aiCheckOf(result);
      if (!result.ok && result.reason !== 'auth') throw checkError(result);
    }
    const valid = outcome.ok;
    const updated = await withTenant(db(), input.workspaceId, async (tx) => {
      const [next] = await tx
        .update(providerCredentials)
        .set({
          status: valid ? 'valid' : 'invalid',
          checkedAt: new Date(),
          ...(result?.ok ? { routes: result.routes, efforts: [...result.available] } : {}),
          ...(valid ? {} : { efforts: [] }),
        })
        .where(eq(providerCredentials.id, row.id))
        .returning();
      await input.after?.(tx, next!);
      return next!;
    });
    return { row: updated, check: outcome };
  }

  /** Removes (destroys) a key; a workspace whose active provider it was goes back to the platform's AI. */
  async function remove(tx: Executor, workspaceId: string, provider: AiProviderId) {
    const [gone] = await tx
      .delete(providerCredentials)
      .where(
        and(
          eq(providerCredentials.workspaceId, workspaceId),
          eq(providerCredentials.provider, provider),
        ),
      )
      .returning({ id: providerCredentials.id, last4: providerCredentials.last4 });
    if (!gone) throw new AppError('E_NOT_FOUND', 'This workspace has no key for that provider.');
    await tx
      .update(workspaces)
      .set({ aiProvider: 'platform' })
      .where(and(eq(workspaces.id, workspaceId), eq(workspaces.aiProvider, provider)));
    return gone;
  }

  /** Chooses what new jobs use; a provider needs a valid stored key (`409 E_PROVIDER_KEY_REQUIRED`). */
  async function setActive(tx: Executor, workspaceId: string, active: AiProviderChoice) {
    if (active !== 'platform') {
      requireOffered(active);
      const [key] = await tx
        .select({ status: providerCredentials.status })
        .from(providerCredentials)
        .where(
          and(
            eq(providerCredentials.workspaceId, workspaceId),
            eq(providerCredentials.provider, active),
          ),
        );
      if (!key || key.status === 'invalid') {
        throw new AppError(
          'E_PROVIDER_KEY_REQUIRED',
          'Add a valid key for this provider before using it.',
        );
      }
    }
    await tx.update(workspaces).set({ aiProvider: active }).where(eq(workspaces.id, workspaceId));
  }

  /**
   * KEY-03 `resolveJobKey`, at admission inside the job's transaction: the workspace's active choice becomes the
   * job's pin. A workspace whose active provider has no valid key gets `409 E_PROVIDER_KEY_REQUIRED`.
   */
  async function pin(tx: Executor, workspaceId: string): Promise<KeyPin> {
    const active = await activeOf(tx, workspaceId);
    if (active === 'platform') return { keySource: 'platform', credentialId: null };
    const [key] = await tx
      .select({ id: providerCredentials.id, status: providerCredentials.status })
      .from(providerCredentials)
      .where(
        and(
          eq(providerCredentials.workspaceId, workspaceId),
          eq(providerCredentials.provider, active),
        ),
      );
    if (!key || key.status === 'invalid') {
      throw new AppError(
        'E_PROVIDER_KEY_REQUIRED',
        'AI is not set up for this workspace: its AI key is missing or was rejected. A workspace owner or admin can fix it in Workspace settings.',
      );
    }
    await tx
      .update(providerCredentials)
      .set({ lastUsedAt: sql`now()` })
      .where(eq(providerCredentials.id, key.id));
    return { keySource: 'workspace', credentialId: key.id };
  }

  /**
   * KEY-03 `openCredential`, on the call path: the pinned key, decrypted in memory, behind that provider's live
   * transport. A removed key stops the job (`E_PROVIDER_KEY_REVOKED`); there is never a fallback to another key.
   */
  async function transportFor(job: {
    workspaceId: string;
    credentialId: string | null;
  }): Promise<JobTransport> {
    const revoked = {
      ok: false as const,
      code: 'E_PROVIDER_KEY_REVOKED' as const,
      message: 'The workspace’s AI key was removed; this job stops rather than use another key.',
    };
    if (!job.credentialId) return revoked;
    const [row] = await withTenant(db(), job.workspaceId, (tx) =>
      tx.select().from(providerCredentials).where(eq(providerCredentials.id, job.credentialId!)),
    );
    if (!row) return revoked;
    const endpoint = endpointOf(row.provider as AiProviderId);
    const apiKey = endpoint === row.endpoint ? open(row) : null;
    if (row.status === 'invalid' || apiKey === null) {
      return {
        ok: false,
        code: 'E_PROVIDER_KEY_INVALID',
        message:
          'The workspace’s AI key is not valid any more. A workspace owner or admin can check or replace it in Workspace settings.',
      };
    }
    const provider = providerConfig(
      row.provider as AiProviderId,
      row.endpoint,
      apiKey,
      routesOf(row),
    );
    const inner = makeTransport(provider, WORKSPACE_RATES);
    // A provider `401`/`403` mid-job marks the key invalid, so owners see it and new jobs are refused.
    const transport: LlmTransport = {
      origin: inner.origin,
      plan: (request) => inner.plan(request),
      async send(request, planned, sendOptions) {
        const answer = await inner.send(request, planned, sendOptions);
        if (answer.failure?.reason === 'auth') {
          await withTenant(db(), job.workspaceId, (tx) =>
            tx
              .update(providerCredentials)
              .set({ status: 'invalid', efforts: [] })
              .where(eq(providerCredentials.id, row.id)),
          ).catch(() => undefined);
        }
        return answer;
      },
    };
    return { ok: true, transport };
  }

  return {
    state,
    save,
    recheck,
    remove,
    setActive,
    pin,
    transportFor,
    summaryOf,
    offered,
  };
}

export type ProviderKeys = ReturnType<typeof createProviderKeys>;
