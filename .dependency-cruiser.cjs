/* REPO §3 layer table as dependency-cruiser rules. `pnpm lint:layers` fails on any violation. */

const deterministic = '(domain|catalog|knowledge|engine|quality|optimizer|scenarios)';
const notTests = { pathNot: '\\.test\\.ts$|/test/' };
const ioLibs = '(^|node_modules/)(openai|pg|pg-boss|drizzle-orm|fastify)(/|$)';

// A core package may import only the listed core packages (and itself); every other layer is off limits.
function layer(name, allowed) {
  return {
    name: `${name}-layer`,
    severity: 'error',
    comment: `core/${name} may import only: ${allowed.map((a) => `core/${a}`).join(', ') || 'nothing internal'}`,
    from: { path: `^core/${name}/` },
    to: {
      path: `^(core/(?!(${[name, ...allowed].join('|')})/)|ai/|frontend/|backend/|database/|tools/)`,
    },
  };
}

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    layer('domain', []),
    layer('catalog', ['domain']),
    layer('knowledge', ['domain', 'catalog']),
    layer('engine', ['domain', 'catalog']),
    layer('quality', ['domain', 'catalog', 'knowledge']),
    layer('optimizer', ['domain', 'catalog', 'engine', 'knowledge']),
    layer('scenarios', ['domain', 'catalog', 'engine', 'optimizer', 'knowledge']),
    {
      name: 'llm-layer',
      severity: 'error',
      comment: 'ai/llm may import only core/domain',
      from: { path: '^ai/llm/' },
      to: { path: '^(core/(?!domain/)|ai/(?!llm/)|frontend/|backend/|database/|tools/)' },
    },
    {
      name: 'ai-layer',
      severity: 'error',
      comment: 'ai/pipelines may import core and ai/llm, never the apps, database or tools',
      from: { path: '^ai/pipelines/' },
      to: { path: '^(frontend/|backend/|database/|tools/)' },
    },
    {
      name: 'web-layer',
      severity: 'error',
      comment: 'frontend never imports ai, the backend, database or tools',
      from: { path: '^frontend/' },
      to: { path: '^(ai/|backend/|database/|tools/)' },
    },
    {
      name: 'database-layer',
      severity: 'error',
      comment: 'database may import only core/domain',
      from: { path: '^database/' },
      to: { path: '^(core/(?!domain/)|ai/|frontend/|backend/|tools/)' },
    },
    {
      name: 'database-only-backend',
      severity: 'error',
      comment: 'Only backend and tools import database',
      from: { pathNot: '^(backend|tools|database)/' },
      to: { path: '^database/' },
    },
    {
      name: 'apps-not-from-tools',
      severity: 'error',
      comment: 'tools are never bundled into frontend or backend',
      from: { path: '^(frontend|backend)/' },
      to: { path: '^tools/' },
    },
    {
      name: 'module-boundaries',
      severity: 'error',
      comment: 'A backend module or frontend feature imports another only through its index.ts',
      from: { path: '^(backend/src/modules|frontend/src/features)/([^/]+)/' },
      to: { path: '^$1/(?!$2/)[^/]+/', pathNot: '^$1/[^/]+/index\\.tsx?$' },
    },
    {
      name: 'kernel-not-modules',
      severity: 'error',
      comment: 'backend/src/core reaches modules only through backend/src/modules/index.ts',
      from: { path: '^backend/src/core/' },
      to: { path: '^backend/src/modules/', pathNot: '^backend/src/modules/index\\.ts$' },
    },
    {
      name: 'shared-not-features',
      severity: 'error',
      comment: 'frontend/src/shared never imports a feature',
      from: { path: '^frontend/src/shared/' },
      to: { path: '^frontend/src/features/' },
    },
    {
      name: 'llm-only-gateway',
      severity: 'error',
      comment: 'Only ai/llm talks to the model gateway (A§4.4 rule 3)',
      from: { pathNot: '^ai/llm/' },
      to: { path: '(^|node_modules/)openai(/|$)' },
    },
    {
      name: 'deterministic-no-node-builtins',
      severity: 'error',
      comment: 'No I/O in deterministic packages',
      from: { path: `^core/${deterministic}/`, ...notTests },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'deterministic-no-io-libs',
      severity: 'error',
      comment: 'No gateway, database or server libraries in deterministic packages',
      from: { path: `^core/${deterministic}/`, ...notTests },
      to: { path: ioLibs },
    },
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'not-to-unresolvable',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '^\\.toolchain|/dist/' },
    tsPreCompilationDeps: true,
    // The frontend's tsconfig adds the @/* alias (frontend/src); every other package resolves without paths.
    tsConfig: { fileName: 'frontend/tsconfig.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'node', 'default', 'types'],
    },
  },
};
