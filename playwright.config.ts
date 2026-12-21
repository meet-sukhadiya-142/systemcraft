import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { defineConfig, devices } from '@playwright/test';

// E2E (REPO §7, §8 stage 15). Playwright starts the built server itself (`pnpm build` first), which serves the SPA from
// apps/web/dist on one origin, so the CSP and the session cookie are the production ones. CI provides APP_ENV=local,
// LLM_TRANSPORT=fixture, a generated APP_ACCESS_CODE and SESSION_SECRET and a migrated PostgreSQL at DATABASE_URL.
// Locally the root .env supplies whatever the environment does not set.
if (existsSync('.env')) {
  for (const [name, value] of Object.entries(parseEnv(readFileSync('.env', 'utf8')))) {
    if (process.env[name] === undefined && value !== undefined) {
      process.env[name] = value;
    }
  }
}

const port = Number(process.env.PORT ?? '3000');
const baseURL = `http://127.0.0.1:${port}`;
const ci = process.env.CI !== undefined && process.env.CI !== '';

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  // The specs share one server and one database; each creates its own projects.
  workers: 1,
  fullyParallel: false,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    viewport: { width: 1600, height: 1000 },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1600, height: 1000 } },
    },
  ],
  webServer: {
    command: 'node apps/server/dist/main.js',
    url: `${baseURL}/healthz`,
    reuseExistingServer: !ci,
    timeout: 120_000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      APP_ENV: process.env.APP_ENV ?? 'local',
      // The judge path always runs on labelled fixtures (REPO §7), even when a developer's .env enables live testing
      // (LLM_TRANSPORT=direct with LLM_PROVIDER=openai): it checks the "Simulated AI" banner and must never spend.
      LLM_TRANSPORT: 'fixture',
      PORT: String(port),
    },
  },
});
