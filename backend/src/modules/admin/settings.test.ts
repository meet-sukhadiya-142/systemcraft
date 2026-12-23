import { createDb, schema } from '@systemcraft/db';
import { testDatabaseUrl } from '@systemcraft/db/testing';
import {
  createInvitationResponseSchema,
  effectiveSettingsResponseSchema,
  errorEnvelopeSchema,
  metaSchema,
  SETTING_KEYS,
} from '@systemcraft/domain';
import { eq, sql } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dbTestApp, signUp, testEnv } from '#core/testing.js';
import { CACHE_MS, createSettings, STALE_MS } from './settings.js';

// Module 07 ADM-02: the settings store and resolver, and the workspace settings routes.

const code = (response: LightMyRequestResponse) => errorEnvelopeSchema.parse(response.json()).code;
const quiet = { warn: () => undefined };

describe.skipIf(!testDatabaseUrl())('ADM-02 settings store and resolver', () => {
  let t: Awaited<ReturnType<typeof dbTestApp>>;
  beforeAll(async () => {
    t = await dbTestApp();
  });
  afterAll(async () => t?.close());

  const call = (cookie: string, method: 'GET' | 'PATCH', url: string, payload?: unknown) =>
    t.app.inject({ method, url, payload: payload as never, headers: { cookie } });

  it('CFG-01: with empty tables every key resolves to its code default', async () => {
    const owner = await signUp(t.app);
    const response = await call(
      owner.cookie,
      'GET',
      `/api/workspaces/${owner.me.activeWorkspace.workspaceId}/settings`,
    );
    expect(response.statusCode).toBe(200);
    const settings = effectiveSettingsResponseSchema.parse(response.json());
    expect(Object.values(settings.source).every((source) => source === 'code')).toBe(true);
    expect(settings.values['workspace.defaultInviteRole']).toBe('editor');
    // Tenants never see model routes (A§2.2).
    expect(settings.values).not.toHaveProperty('ai.routes');
    expect(Object.keys(settings.values).length).toBe(SETTING_KEYS.length - 1);
  });

  it('lets an owner change a workspace setting, audited with the old and new value; members only read', async () => {
    const owner = await signUp(t.app);
    const workspaceId = owner.me.activeWorkspace.workspaceId;
    const url = `/api/workspaces/${workspaceId}/settings`;
    const changed = await call(owner.cookie, 'PATCH', url, {
      patch: { 'workspace.defaultInviteRole': 'viewer' },
      reason: 'Reviewers first',
    });
    expect(changed.statusCode).toBe(200);
    const settings = effectiveSettingsResponseSchema.parse(changed.json());
    expect([
      settings.values['workspace.defaultInviteRole'],
      settings.source['workspace.defaultInviteRole'],
    ]).toEqual(['viewer', 'workspace']);
    const [event] = await t.asSystem((tx) =>
      tx.select().from(schema.auditEvents).where(eq(schema.auditEvents.action, 'settings.changed')),
    );
    expect(event).toMatchObject({
      workspaceId,
      actorUserId: owner.me.user.userId,
      details: {
        reason: 'Reviewers first',
        changes: [{ key: 'workspace.defaultInviteRole', from: null, to: 'viewer' }],
      },
    });

    const invitation = await call(owner.cookie, 'PATCH', url, {
      patch: { 'workspace.defaultInviteRole': null },
    });
    expect(
      effectiveSettingsResponseSchema.parse(invitation.json()).source[
        'workspace.defaultInviteRole'
      ],
    ).toBe('code');

    const created = await t.app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/invitations`,
      payload: { role: 'editor' },
      headers: { cookie: owner.cookie },
    });
    const editor = await signUp(t.app, {
      invitationToken: createInvitationResponseSchema
        .parse(created.json())
        .url.split('/invite/')[1]!,
    });
    expect((await call(editor.cookie, 'GET', url)).statusCode).toBe(200);
    expect(
      code(
        await call(editor.cookie, 'PATCH', url, {
          patch: { 'workspace.defaultInviteRole': 'viewer' },
        }),
      ),
    ).toBe('E_FORBIDDEN_ROLE');
  });

  it('CFG-04: refuses an unknown key, a platform key and an out-of-bounds value, naming the key and bounds', async () => {
    const owner = await signUp(t.app);
    const url = `/api/workspaces/${owner.me.activeWorkspace.workspaceId}/settings`;
    for (const patch of [
      { 'foo.bar': 1 },
      { 'auth.sessionHours': 12 },
      { 'workspace.defaultInviteRole': 'owner' },
    ]) {
      const response = await call(owner.cookie, 'PATCH', url, { patch });
      expect(response.statusCode).toBe(422);
      const envelope = errorEnvelopeSchema.parse(response.json());
      expect(envelope.code).toBe('E_SETTING_INVALID');
      expect(envelope.details[0]!.field).toBe(`/patch/${Object.keys(patch)[0]}`);
    }
    const bounded = errorEnvelopeSchema.parse(
      (
        await call(owner.cookie, 'PATCH', url, {
          patch: { 'workspace.defaultInviteRole': 'owner' },
        })
      ).json(),
    );
    expect(bounded.details[0]).toMatchObject({ allowed: ['editor', 'viewer'] });
  });

  it('answers 404 for a workspace the caller does not belong to', async () => {
    const ada = await signUp(t.app);
    const bob = await signUp(t.app);
    const response = await call(
      ada.cookie,
      'GET',
      `/api/workspaces/${bob.me.activeWorkspace.workspaceId}/settings`,
    );
    expect(code(response)).toBe('E_NOT_FOUND');
  });

  it('CFG-02: a platform change reaches requests at once after NOTIFY settings_changed, without a restart', async () => {
    const before = metaSchema.parse((await t.app.inject('/api/meta')).json());
    expect(before.signup.invitationRequired).toBe(false);
    await t.asSystem(async (tx) => {
      await tx.insert(schema.platformSettings).values({ key: 'auth.signup', value: 'invite_only' });
      await tx.execute(sql`SELECT pg_notify('settings_changed', 'platform')`);
    });
    await expect
      .poll(
        async () =>
          metaSchema.parse((await t.app.inject('/api/meta')).json()).signup.invitationRequired,
        {
          timeout: 5000,
        },
      )
      .toBe(true);
    const refused = await t.app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: {
        firstName: 'N',
        lastName: 'O',
        email: 'no-invite@example.com',
        password: 'correct-horse-battery',
      },
    });
    expect(code(refused)).toBe('E_ACCESS_DENIED');
    await t.asSystem(async (tx) => {
      await tx
        .delete(schema.platformSettings)
        .where(eq(schema.platformSettings.key, 'auth.signup'));
      await tx.execute(sql`SELECT pg_notify('settings_changed', 'platform')`);
    });
    await expect
      .poll(
        async () =>
          metaSchema.parse((await t.app.inject('/api/meta')).json()).signup.invitationRequired,
        { timeout: 5000 },
      )
      .toBe(false);
  });

  it('caches for 30 s, then serves the last values for up to 5 minutes when the table is unreachable', async () => {
    let clock = 1_000_000;
    const db = createDb(t.url, { max: 1, role: t.role });
    const warnings: string[] = [];
    const settings = createSettings({
      env: testEnv(),
      db,
      log: () => ({ warn: (_: object, message: string) => void warnings.push(message) }),
      now: () => clock,
    });
    const owner = await signUp(t.app);
    const workspaceId = owner.me.activeWorkspace.workspaceId;
    await settings.writeWorkspace({
      workspaceId,
      patch: { 'workspace.defaultInviteRole': 'viewer' },
      actorUserId: owner.me.user.userId,
    });
    expect((await settings.forWorkspace(workspaceId))['workspace.defaultInviteRole']).toBe(
      'viewer',
    );
    // Another process changes it without a NOTIFY this instance hears: the cache holds for up to 30 s.
    await t.asSystem((tx) =>
      tx
        .update(schema.workspaceSettings)
        .set({ settings: { 'workspace.defaultInviteRole': 'editor' } })
        .where(eq(schema.workspaceSettings.workspaceId, workspaceId)),
    );
    clock += CACHE_MS - 1;
    expect((await settings.forWorkspace(workspaceId))['workspace.defaultInviteRole']).toBe(
      'viewer',
    );
    clock += 2;
    expect((await settings.forWorkspace(workspaceId))['workspace.defaultInviteRole']).toBe(
      'editor',
    );

    await db.close();
    clock += CACHE_MS + 1;
    expect((await settings.forWorkspace(workspaceId))['workspace.defaultInviteRole']).toBe(
      'editor',
    );
    expect(warnings).toContain('settings unreachable; serving cached values');
    clock += STALE_MS;
    expect((await settings.forWorkspace(workspaceId))['workspace.defaultInviteRole']).toBe(
      'editor',
    );
    expect(warnings).toContain('settings unreachable; using defaults');
    await settings.close();
  });

  it('runs without a database on the code and environment defaults', async () => {
    const settings = createSettings({
      env: testEnv({ RATE_LIMIT_API_PER_MIN: '120' }),
      db: null,
      log: () => quiet,
    });
    const values = await settings.platform();
    expect(values['limits.apiPerUserPerMin']).toBe(120);
    expect((await settings.effective(null)).source['limits.apiPerUserPerMin']).toBe('env');
  });
});
