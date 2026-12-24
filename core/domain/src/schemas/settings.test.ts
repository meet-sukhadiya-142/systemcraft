import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  resolveSettings,
  SETTING_KEYS,
  SETTINGS,
  type SettingsEnv,
  validateSettingsPatch,
  workspaceVisibleKeys,
} from './settings.js';

// Module 07 ADM-01/ADM-02: the registry and the pure resolver.

const local: SettingsEnv = { appEnv: 'local', vars: {} };
const preview: SettingsEnv = { appEnv: 'preview', vars: {} };
const envs = [local, preview, { appEnv: 'crest', vars: {} } satisfies SettingsEnv];

const within = (value: unknown, bounds: { min?: number; max?: number; allowed?: string[] }) => {
  if (typeof value === 'number') {
    return value >= (bounds.min ?? -Infinity) && value <= (bounds.max ?? Infinity);
  }
  if (typeof value === 'string' && bounds.allowed) return bounds.allowed.includes(value);
  return true;
};

describe('settings registry (ADM-01)', () => {
  it.each(SETTING_KEYS)('%s: the default parses and lies within its bounds everywhere', (key) => {
    for (const env of envs) {
      const def = SETTINGS[key];
      const value = def.default(env);
      expect(def.schema.safeParse(value).success).toBe(true);
      expect(within(value, def.bounds(env))).toBe(true);
    }
  });

  it('holds no secret, URL or host mapping (ADM-FR-08)', () => {
    // A name that ends in a secret or an address noun would hold one (`auth.passwordMinLength` is a policy).
    const suspicious =
      /(secret|password|passwd|token|key|credential|url|uri|host|hostname|origin|endpoint|cert|cabundle)$/i;
    for (const key of SETTING_KEYS) {
      for (const segment of key.split('.'))
        expect(segment, `setting name ${key}`).not.toMatch(suspicious);
      const value = JSON.stringify(SETTINGS[key].default(local));
      expect(value, `default of ${key}`).not.toMatch(/https?:\/\/|\b\d{1,3}(\.\d{1,3}){3}\b/);
    }
  });

  it('hides model routes from workspaces (A§2.2)', () => {
    expect(workspaceVisibleKeys()).not.toContain('ai.routes');
  });
});

describe('resolveSettings (ADM-02)', () => {
  it('with empty layers every value is the code default (CFG-01)', () => {
    const resolved = resolveSettings({ platform: {} }, preview);
    for (const key of SETTING_KEYS) {
      expect(resolved.values[key]).toEqual(SETTINGS[key].default(preview));
      expect(resolved.source[key]).toBe('code');
    }
  });

  it('never resolves outside the code bounds, whatever the layers hold', () => {
    const anyValue = fc.oneof(
      fc.integer({ min: -10_000, max: 10_000 }),
      fc.double({ noNaN: true }),
      fc.string(),
      fc.boolean(),
      fc.constant(null),
      fc.constantFrom('open', 'invite_or_code', 'invite_only', 'editor', 'viewer', 'owner'),
    );
    const layer = fc.dictionary(fc.constantFrom(...SETTING_KEYS), anyValue);
    fc.assert(
      fc.property(
        layer,
        layer,
        layer,
        fc.constantFrom(...envs),
        (platform, workspace, overrides, env) => {
          const resolved = resolveSettings({ platform, workspace, overrides }, env);
          for (const key of SETTING_KEYS) {
            expect(SETTINGS[key].schema.safeParse(resolved.values[key]).success).toBe(true);
            expect(within(resolved.values[key], SETTINGS[key].bounds(env))).toBe(true);
          }
        },
      ),
    );
  });

  it('never lets a workspace value change a platform setting (ADM-FR-05)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 30 }),
        fc.integer({ min: 1, max: 30 }),
        (platform, mine) => {
          const resolved = resolveSettings(
            {
              platform: { 'limits.aiJobsPerUserPer10Min': platform },
              workspace: { 'limits.aiJobsPerUserPer10Min': mine },
            },
            local,
          );
          expect(resolved.values['limits.aiJobsPerUserPer10Min']).toBe(platform);
          expect(resolved.source['limits.aiJobsPerUserPer10Min']).toBe('platform');
        },
      ),
    );
  });

  it('applies precedence workspace › platform › environment › code for workspace keys', () => {
    const key = 'workspace.defaultInviteRole';
    expect(resolveSettings({ platform: {} }, local).source[key]).toBe('code');
    expect(resolveSettings({ platform: { [key]: 'viewer' } }, local).values[key]).toBe('viewer');
    const both = resolveSettings(
      { platform: { [key]: 'viewer' }, workspace: { [key]: 'editor' } },
      local,
    );
    expect([both.values[key], both.source[key]]).toEqual(['editor', 'workspace']);
  });

  it('places the environment default between the platform value and the code default', () => {
    const env: SettingsEnv = { appEnv: 'local', vars: { RATE_LIMIT_API_PER_MIN: '120' } };
    const fromEnv = resolveSettings({ platform: {} }, env);
    expect([
      fromEnv.values['limits.apiPerUserPerMin'],
      fromEnv.source['limits.apiPerUserPerMin'],
    ]).toEqual([120, 'env']);
    const platform = resolveSettings({ platform: { 'limits.apiPerUserPerMin': 600 } }, env);
    expect(platform.values['limits.apiPerUserPerMin']).toBe(600);
  });

  it('resolves ai.routes from LLM_MODEL_ROUTES with source env, and a platform value overrides it', () => {
    const routes = { design: { primary: 'model-a', fallback: null } };
    const env: SettingsEnv = {
      appEnv: 'local',
      vars: { LLM_MODEL_ROUTES: JSON.stringify(routes) },
    };
    const resolved = resolveSettings({ platform: {} }, env);
    expect(resolved.values['ai.routes']).toEqual(routes);
    expect(resolved.source['ai.routes']).toBe('env');
    const override = { fast: { primary: 'model-b', fallback: 'model-a' } };
    expect(
      resolveSettings({ platform: { 'ai.routes': override } }, env).values['ai.routes'],
    ).toEqual(override);
  });

  it('D-46 opens auth.signup by default on every deployment; an administrator may tighten it', () => {
    for (const env of envs)
      expect(resolveSettings({ platform: {} }, env).values['auth.signup']).toBe('open');
    const stored = resolveSettings({ platform: { 'auth.signup': 'invite_or_code' } }, preview);
    expect(stored.values['auth.signup']).toBe('invite_or_code');
  });
});

describe('module 04 P-6 browser settings', () => {
  it('defaults the autosave idle time, recent projects and typing delay, within their bounds', () => {
    const { values, bounds } = resolveSettings({ platform: {} }, preview);
    expect(values['editor.autosaveIdleMs']).toBe(2000);
    expect(values['editor.recentProjects']).toBe(8);
    expect(values['preview.typingDebounceMs']).toBe(50);
    expect(bounds['editor.autosaveIdleMs']).toEqual({ min: 500, max: 10_000 });
    expect(validateSettingsPatch('platform', { 'preview.typingDebounceMs': 300 }, preview).ok).toBe(
      false,
    );
  });
});

describe('validateSettingsPatch (ADM-FR-04)', () => {
  it('rejects an out-of-bounds value and an unknown key, naming the key and bounds (CFG-04)', () => {
    const result = validateSettingsPatch(
      'platform',
      { 'auth.sessionHours': 48, 'foo.bar': 1 },
      local,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problems).toEqual([
      expect.objectContaining({ key: 'auth.sessionHours', bounds: { min: 1, max: 24 } }),
      expect.objectContaining({ key: 'foo.bar', message: 'Unknown setting' }),
    ]);
  });

  it('rejects a key of the other tier, and accepts any sign-up gate on every deployment (D-46)', () => {
    expect(validateSettingsPatch('workspace', { 'auth.sessionHours': 12 }, local).ok).toBe(false);
    for (const gate of ['open', 'invite_or_code', 'invite_only']) {
      expect(validateSettingsPatch('platform', { 'auth.signup': gate }, preview).ok).toBe(true);
    }
  });

  it('accepts valid values and null (clear)', () => {
    expect(
      validateSettingsPatch('workspace', { 'workspace.defaultInviteRole': 'viewer' }, local),
    ).toEqual({ ok: true, values: { 'workspace.defaultInviteRole': 'viewer' } });
    expect(
      validateSettingsPatch('workspace', { 'workspace.defaultInviteRole': null }, local).ok,
    ).toBe(true);
  });
});
