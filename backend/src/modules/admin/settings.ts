import { type DbHandle, type Executor, type PoolClient, schema, withTenant } from '@systemcraft/db';
import {
  AppError,
  type EffectiveSettings,
  type EffectiveSettingsResponse,
  resolveSettings,
  type SettingLayers,
  type SettingsEnv,
  type SettingValues,
  validateSettingsPatch,
  workspaceVisibleKeys,
} from '@systemcraft/domain';
import { eq, inArray, sql } from 'drizzle-orm';
import type { Env } from '#core/config/env.js';
import type { SettingsSource } from '#core/http/context.js';
import { audit } from '#modules/identity/index.js';

// Module 07 ADM-02: the settings store and resolver. One resolution per request goes on `req.ctx.config`;
// jobs pin theirs at creation. Values are cached in process for 30 s, invalidated sooner by NOTIFY
// settings_changed (and at once in the writing process); if the tables are unreachable the last values are
// served for up to 5 minutes, then the code and environment defaults (ADM-NFR-03).

const { platformSettings, workspaceSettings } = schema;

export const CACHE_MS = 30_000;
export const STALE_MS = 5 * 60_000;
const CHANNEL = 'settings_changed';
const PLATFORM = 'platform';

type Layer = Readonly<Record<string, unknown>>;
interface Cached<T> {
  value: T;
  at: number;
}

interface Logger {
  warn: (obj: object, msg: string) => void;
}

const asLayer = (value: unknown): Layer =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Layer) : {};

export interface SettingsService extends SettingsSource {
  /** The effective values, their sources and bounds; `workspaceId` null = platform level. */
  effective(workspaceId: string | null): Promise<EffectiveSettings>;
  /** ADM-FR-04, ADM-FR-07: validated, audited workspace-tier writes; `null` clears a key. */
  writeWorkspace(change: {
    workspaceId: string;
    patch: Record<string, unknown>;
    actorUserId: string;
    reason?: string;
  }): Promise<void>;
  /** Platform-tier writes (no route in the core release: ADM-03 adds the administrator). */
  writePlatform(change: {
    patch: Record<string, unknown>;
    actorUserId: string | null;
    reason?: string;
  }): Promise<void>;
  /** Drops cached values: `platform`, a workspace ID, or everything. */
  invalidate(scope?: string): void;
  /** Starts listening for NOTIFY settings_changed (other processes' writes). */
  listen(): Promise<void>;
  close(): Promise<void>;
}

export function settingsEnvOf(env: Env): SettingsEnv {
  return { appEnv: env.appEnv, vars: env.settingDefaults };
}

export function createSettings(deps: {
  env: Env;
  db: DbHandle | null;
  log: () => Logger;
  now?: () => number;
}): SettingsService {
  const now = deps.now ?? Date.now;
  const env = settingsEnvOf(deps.env);
  let platform: Cached<Layer> | null = null;
  const workspaces = new Map<string, Cached<{ settings: Layer; overrides: Layer }>>();
  let listener: PoolClient | null = null;
  let retry: NodeJS.Timeout | null = null;
  let closed = false;

  async function cachedLoad<T>(
    cached: Cached<T> | null | undefined,
    load: () => Promise<T>,
    fallback: T,
    what: string,
  ): Promise<{ value: T; fresh: boolean }> {
    if (cached && now() - cached.at < CACHE_MS) return { value: cached.value, fresh: false };
    try {
      return { value: await load(), fresh: true };
    } catch (error) {
      if (cached && now() - cached.at < STALE_MS) {
        deps
          .log()
          .warn(
            { what, error: (error as Error).message },
            'settings unreachable; serving cached values',
          );
        return { value: cached.value, fresh: false };
      }
      deps
        .log()
        .warn({ what, error: (error as Error).message }, 'settings unreachable; using defaults');
      return { value: fallback, fresh: false };
    }
  }

  async function platformLayer(): Promise<Layer> {
    const db = deps.db;
    if (!db) return {};
    const { value, fresh } = await cachedLoad(
      platform,
      async () => {
        const rows = await db.db.select().from(platformSettings);
        return Object.fromEntries(rows.map((row) => [row.key, row.value]));
      },
      {},
      PLATFORM,
    );
    if (fresh) platform = { value, at: now() };
    return value;
  }

  async function workspaceLayer(workspaceId: string) {
    const db = deps.db;
    const empty = { settings: {}, overrides: {} };
    if (!db) return empty;
    const { value, fresh } = await cachedLoad(
      workspaces.get(workspaceId),
      () =>
        withTenant(db.db, workspaceId, async (tx) => {
          const [row] = await tx
            .select()
            .from(workspaceSettings)
            .where(eq(workspaceSettings.workspaceId, workspaceId));
          return { settings: asLayer(row?.settings), overrides: asLayer(row?.overrides) };
        }),
      empty,
      workspaceId,
    );
    if (fresh) workspaces.set(workspaceId, { value, at: now() });
    return value;
  }

  async function layers(workspaceId: string | null): Promise<SettingLayers> {
    const base = await platformLayer();
    if (!workspaceId) return { platform: base };
    const { settings, overrides } = await workspaceLayer(workspaceId);
    return { platform: base, workspace: settings, overrides };
  }

  const effective = async (workspaceId: string | null) =>
    resolveSettings(await layers(workspaceId), env);

  function invalidate(scope?: string) {
    if (!scope) {
      platform = null;
      workspaces.clear();
    } else if (scope === PLATFORM) platform = null;
    else workspaces.delete(scope);
  }

  function refuse(problems: { key: string; message: string; bounds?: object }[]): never {
    const first = problems[0]!;
    throw new AppError('E_SETTING_INVALID', `${first.key}: ${first.message}.`, {
      details: problems.map((problem) => ({
        field: `/patch/${problem.key}`,
        message: problem.message,
        ...(problem.bounds ?? {}),
      })),
    });
  }

  const notify = (tx: Executor, scope: string) =>
    tx.execute(sql`SELECT pg_notify(${CHANNEL}, ${scope})`);

  return {
    platform: async (): Promise<SettingValues> => (await effective(null)).values,
    forWorkspace: async (workspaceId: string): Promise<SettingValues> =>
      (await effective(workspaceId)).values,
    effective,
    invalidate,

    async writeWorkspace({ workspaceId, patch, actorUserId, reason }) {
      const checked = validateSettingsPatch('workspace', patch, env);
      if (!checked.ok) refuse(checked.problems);
      const db = deps.db;
      if (!db) throw new AppError('E_UNAVAILABLE', 'The database is not configured.');
      await withTenant(db.db, workspaceId, async (tx) => {
        const [row] = await tx
          .select()
          .from(workspaceSettings)
          .where(eq(workspaceSettings.workspaceId, workspaceId))
          .for('update');
        const before = { ...asLayer(row?.settings) };
        const after: Record<string, unknown> = { ...before };
        for (const [key, value] of Object.entries(checked.values)) {
          if (value === null) delete after[key];
          else after[key] = value;
        }
        await tx
          .insert(workspaceSettings)
          .values({ workspaceId, settings: after, updatedBy: actorUserId })
          .onConflictDoUpdate({
            target: workspaceSettings.workspaceId,
            set: {
              settings: after,
              version: sql`${workspaceSettings.version} + 1`,
              updatedBy: actorUserId,
              updatedAt: new Date(),
            },
          });
        await audit(tx, {
          workspaceId,
          actorUserId,
          action: 'settings.changed',
          targetType: 'workspace_settings',
          targetId: workspaceId,
          details: {
            reason: reason ?? null,
            changes: Object.keys(checked.values).map((key) => ({
              key,
              from: before[key] ?? null,
              to: after[key] ?? null,
            })),
          },
        });
        await notify(tx, workspaceId);
      });
      invalidate(workspaceId);
    },

    async writePlatform({ patch, actorUserId, reason }) {
      const checked = validateSettingsPatch('platform', patch, env);
      if (!checked.ok) refuse(checked.problems);
      const db = deps.db;
      if (!db) throw new AppError('E_UNAVAILABLE', 'The database is not configured.');
      await db.db.transaction(async (tx) => {
        const keys = Object.keys(checked.values);
        const rows = keys.length
          ? await tx
              .select()
              .from(platformSettings)
              .where(inArray(platformSettings.key, keys))
              .for('update')
          : [];
        const before = Object.fromEntries(rows.map((row) => [row.key, row.value]));
        for (const [key, value] of Object.entries(checked.values)) {
          if (value === null) {
            await tx.delete(platformSettings).where(eq(platformSettings.key, key));
            continue;
          }
          await tx
            .insert(platformSettings)
            .values({ key, value, updatedBy: actorUserId })
            .onConflictDoUpdate({
              target: platformSettings.key,
              set: {
                value,
                version: sql`${platformSettings.version} + 1`,
                updatedBy: actorUserId,
                updatedAt: new Date(),
              },
            });
        }
        await audit(tx, {
          workspaceId: null,
          actorUserId,
          action: 'settings.changed',
          targetType: 'platform_settings',
          details: {
            reason: reason ?? null,
            changes: keys.map((key) => ({
              key,
              from: before[key] ?? null,
              to: checked.values[key],
            })),
          },
        });
        await notify(tx, PLATFORM);
      });
      invalidate(PLATFORM);
    },

    async listen() {
      const db = deps.db;
      if (!db || listener || closed) return;
      try {
        const client = await db.pool.connect();
        client.on('notification', (message) => {
          if (message.channel === CHANNEL) invalidate(message.payload || undefined);
        });
        client.on('error', () => {
          client.release(true);
          if (listener === client) listener = null;
          // Another process's writes reach us again after a reconnect; until then the 30 s cache bounds it.
          if (!closed) retry = setTimeout(() => void this.listen(), 5000).unref();
        });
        await client.query(`LISTEN ${CHANNEL}`);
        listener = client;
      } catch (error) {
        deps.log().warn({ error: (error as Error).message }, 'settings listener unavailable');
        if (!closed) retry = setTimeout(() => void this.listen(), 5000).unref();
      }
    },

    async close() {
      closed = true;
      if (retry) clearTimeout(retry);
      const client = listener;
      listener = null;
      if (client) {
        await client.query(`UNLISTEN ${CHANNEL}`).catch(() => undefined);
        client.release();
      }
    },
  };
}

/** The keys a workspace member may read (never model routes, A§2.2), with their sources and bounds. */
export function visibleTo(effective: EffectiveSettings): EffectiveSettingsResponse {
  const view: EffectiveSettingsResponse = { values: {}, source: {}, bounds: {} };
  for (const key of workspaceVisibleKeys()) {
    view.values[key] = effective.values[key];
    view.source[key] = effective.source[key];
    view.bounds[key] = effective.bounds[key];
  }
  return view;
}
