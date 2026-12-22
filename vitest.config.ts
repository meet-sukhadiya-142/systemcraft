import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// One Vitest project per workspace package (pnpm-workspace.yaml), named after the package rather than
// its folder (`frontend/` is `@systemcraft/web`), so `pnpm --filter @systemcraft/<name> test` runs one.
const root = new URL('./', import.meta.url);
const children = (group: string): string[] =>
  existsSync(new URL(group, root))
    ? readdirSync(new URL(group, root), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => `${group}/${entry.name}`)
    : [];

const projects = [
  'frontend',
  'backend',
  'database',
  ...children('ai'),
  ...children('core'),
  ...children('tools'),
]
  .filter((dir) => existsSync(new URL(`${dir}/package.json`, root)))
  .map((dir) => ({
    // The web app runs its tests in jsdom with its own Vite config (aliases, React plugin).
    ...(dir === 'frontend' ? { extends: './frontend/vite.config.ts' } : {}),
    test: {
      name: (
        JSON.parse(readFileSync(new URL(`${dir}/package.json`, root), 'utf8')) as { name: string }
      ).name,
      root: `./${dir}`,
      include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
      ...(dir === 'frontend'
        ? { environment: 'jsdom', setupFiles: ['./test/setup.ts'], css: false }
        : {}),
    },
  }));

export default defineConfig({
  test: {
    projects,
    exclude: ['**/node_modules/**', '**/dist/**', '.toolchain/**'],
  },
});
