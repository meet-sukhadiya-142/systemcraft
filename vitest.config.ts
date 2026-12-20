import { readdirSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// One Vitest project per workspace package, so `pnpm --filter @systemcraft/<name> test` runs one.
const projects = ['apps', 'packages', 'tools'].flatMap((group) =>
  readdirSync(new URL(`./${group}`, import.meta.url), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({
      test: {
        name: `@systemcraft/${entry.name}`,
        root: `./${group}/${entry.name}`,
        include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
      },
    })),
);

export default defineConfig({
  test: {
    projects,
    exclude: ['**/node_modules/**', '**/dist/**', '.toolchain/**'],
  },
});
