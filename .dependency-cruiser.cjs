/* REPO §3 layer table as dependency-cruiser rules. `pnpm lint:layers` fails on any violation. */

const deterministic = '(domain|catalog|knowledge|engine|quality|optimizer|scenarios)';
const notTests = { pathNot: '\\.test\\.ts$|/test/' };
const ioLibs = '(^|node_modules/)(openai|pg|pg-boss|drizzle-orm|fastify)(/|$)';

// A package may import only the listed packages (and itself); apps and tools are always off limits.
function layer(name, allowed) {
  return {
    name: `${name}-layer`,
    severity: 'error',
    comment: `${name} may import only: ${allowed.join(', ') || 'nothing internal'}`,
    from: { path: `^packages/${name}/` },
    to: { path: `^(packages/(?!(${[name, ...allowed].join('|')})/)|apps/|tools/)` },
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
    layer('llm', ['domain']),
    {
      name: 'ai-layer',
      severity: 'error',
      comment: 'ai may import every package, never apps or tools',
      from: { path: '^packages/ai/' },
      to: { path: '^(apps/|tools/)' },
    },
    {
      name: 'web-layer',
      severity: 'error',
      comment: 'apps/web never imports llm, ai, the server or tools',
      from: { path: '^apps/web/' },
      to: { path: '^(packages/(llm|ai)/|apps/server/|tools/)' },
    },
    {
      name: 'apps-not-from-tools',
      severity: 'error',
      comment: 'tools are never bundled into apps',
      from: { path: '^apps/' },
      to: { path: '^tools/' },
    },
    {
      name: 'llm-only-gateway',
      severity: 'error',
      comment: 'Only packages/llm talks to the model gateway (A§4.4 rule 3)',
      from: { pathNot: '^packages/llm/' },
      to: { path: '(^|node_modules/)openai(/|$)' },
    },
    {
      name: 'deterministic-no-node-builtins',
      severity: 'error',
      comment: 'No I/O in deterministic packages',
      from: { path: `^packages/${deterministic}/`, ...notTests },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'deterministic-no-io-libs',
      severity: 'error',
      comment: 'No gateway, database or server libraries in deterministic packages',
      from: { path: `^packages/${deterministic}/`, ...notTests },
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
    tsConfig: { fileName: 'tsconfig.base.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'node', 'default', 'types'],
    },
  },
};
