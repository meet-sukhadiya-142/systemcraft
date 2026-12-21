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
].map((name) => `packages/${name}/**/*.ts`);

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
    files: ['apps/server/**/*.ts', 'tools/**/*.ts'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: { '@typescript-eslint/no-floating-promises': 'error' },
  },
  {
    // CONTRACTS §10 check 3: no `any` at the route boundaries; request and response types come from packages/domain.
    files: ['apps/server/src/http/**/*.ts', 'apps/server/src/services/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unsafe-argument': 'error',
      '@typescript-eslint/no-unsafe-assignment': 'error',
      '@typescript-eslint/no-unsafe-call': 'error',
      '@typescript-eslint/no-unsafe-member-access': 'error',
      '@typescript-eslint/no-unsafe-return': 'error',
    },
  },
  {
    // CONTRACTS §10 check 11: the pipeline adapters and the pipelines type-check with no type assertions (`as const`
    // stays allowed).
    files: ['apps/server/src/jobs/**/*.ts', 'packages/ai/**/*.ts'],
    rules: {
      '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
    },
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
    files: ['**/*.test.{ts,tsx}', '**/test/**/*.{ts,tsx}'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
]);
