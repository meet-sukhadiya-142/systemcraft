import { randomBytes } from 'node:crypto';
import type { AppConfig } from '../../src/core/config/env.js';

export const TEAM_CODE = 'team-access-code-for-tests';
export const JUDGE_CODE = 'judge-access-code-for-tests';

/** A local configuration; `databaseUrl` is never dialled unless a test passes a real database. */
export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    appEnv: 'local',
    role: 'all',
    port: 0,
    logLevel: 'silent',
    databaseUrl: 'postgres://unused@127.0.0.1:1/unused',
    teamAccessCode: TEAM_CODE,
    judgeAccessCode: null,
    sessionKey: randomBytes(32),
    hostId: 'test-host',
    reviewAutoRun: false,
    llm: { transport: 'fixture' },
    aiMode: 'simulated',
    trustProxy: false,
    secureTransport: false,
    apiDocs: false,
    shutdownGraceMs: 10_000,
    computeThreads: 2,
    rateLimits: { loginFailures: 5, aiJobs: 10, apiPerMin: 300 },
    ...overrides,
  };
}
