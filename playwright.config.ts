import { defineConfig, devices } from '@playwright/test';

// `pnpm build && pnpm test:e2e`: browser journeys against the built server (REPO §2). It runs on its own
// port, so `pnpm dev` can stay up. Set E2E_BASE_URL to test a server that is already running.
const port = 3100;
const external = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'evidence/e2e',
  forbidOnly: Boolean(process.env.CI),
  // One server with per-user rate limits: journeys run one at a time.
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: external ?? `http://localhost:${port}`,
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: external
    ? undefined
    : {
        command: 'node tools/setup/with-db.mjs node tests/e2e/server.mjs',
        url: `http://localhost:${port}/readyz`,
        env: { PORT: String(port) },
        timeout: 60_000,
        gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
      },
});
