import js from '@eslint/js';
import globals from 'globals';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

// REPO §3: deterministic packages never touch I/O, clock, randomness or approximated maths.
const deterministicFiles = [
  'domain',
  'catalog',
  'knowledge',
  'engine',
  'quality',
  'optimizer',
  'scenarios',
].map((name) => `core/${name}/**/*.ts`);

const restrictedMath = [
  'random',
  'exp',
  'expm1',
  'log',
  'log1p',
  'log2',
  'log10',
  'pow',
  'sqrt',
  'cbrt',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'atan2',
  'sinh',
  'cosh',
  'tanh',
  'asinh',
  'acosh',
  'atanh',
].map((property) => ({
  object: 'Math',
  property,
  message: 'Implementation-approximated or impure; use the engine deterministic helpers (A§8.2).',
}));

export default defineConfig([
  globalIgnores([
    '.toolchain/**',
    '**/node_modules/**',
    '**/dist/**',
    '**/coverage/**',
    '.turbo/**',
    'docs/**',
    'evidence/**',
    // vendored agent skills (installed by `npx skills` or a skill's own installer)
    '.agents/**',
    '.claude/skills/**',
    '.github/skills/**',
  ]),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['**/*.{js,cjs,mjs}'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['**/*.{ts,tsx}'],
    rules: { 'no-console': 'error' },
  },
  {
    files: ['tools/**/*.ts'],
    rules: { 'no-console': 'off' },
  },
  {
    // The VM serves the app over plain HTTP (D-45): APIs limited to secure contexts are missing there, so the
    // web app reaches them only through the fallbacks in frontend/src/shared/browser.ts.
    files: ['frontend/src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'crypto',
          property: 'randomUUID',
          message: 'Missing on plain HTTP (the VM): use randomUuid() from @/shared/browser.',
        },
        {
          object: 'navigator',
          property: 'clipboard',
          message: 'Missing on plain HTTP (the VM): use copyText() from @/shared/browser.',
        },
      ],
    },
  },
  {
    files: ['backend/**/*.ts', 'database/**/*.ts', 'tools/**/*.ts'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: { '@typescript-eslint/no-floating-promises': 'error' },
  },
  {
    files: deterministicFiles,
    ignores: ['**/*.test.ts', '**/test/**'],
    rules: {
      'no-restricted-properties': [
        'error',
        ...restrictedMath,
        { object: 'Date', property: 'now', message: 'Reads the clock.' },
        { object: 'performance', property: 'now', message: 'Reads the clock.' },
        { object: 'crypto', property: 'getRandomValues', message: 'Randomness.' },
        { object: 'crypto', property: 'randomUUID', message: 'Randomness.' },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "BinaryExpression[operator='**']",
          message: '`**` is implementation-approximated like Math.pow.',
        },
        {
          selector: "AssignmentExpression[operator='**=']",
          message: '`**=` is implementation-approximated like Math.pow.',
        },
        { selector: "NewExpression[callee.name='Date']", message: 'Reads the clock.' },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'fetch', message: 'No I/O in deterministic packages.' },
        { name: 'setTimeout', message: 'No timing in deterministic packages.' },
        { name: 'setInterval', message: 'No timing in deterministic packages.' },
        { name: 'process', message: 'No process access in deterministic packages.' },
      ],
      'no-restricted-imports': [
        'error',
        {
          paths: ['openai', 'pg', 'pg-boss', 'drizzle-orm', 'fastify'],
          patterns: ['node:*'],
        },
      ],
    },
  },
  {
    // CONTRACTS §10 check 11: the pipelines and their adapters type everything through the schemas, never by a cast.
    files: ['backend/src/modules/jobs/**/*.ts', 'ai/pipelines/**/*.ts'],
    ignores: ['**/*.test.ts', '**/test/**'],
    rules: {
      '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
    },
  },
  {
    files: ['**/*.test.{ts,tsx}', '**/test/**/*.{ts,tsx}'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
]);
