import type { FastifyInstance } from 'fastify';
import type { ModuleContext } from '#core/http/context.js';
import { admin, type SettingsService } from './admin/index.js';
import { catalog } from './catalog/index.js';
import { editor } from './editor/index.js';
import { createVersionService } from './editor/index.js';
import { createRunService, engine } from './engine/index.js';
import { identity } from './identity/index.js';
import { jobs } from './jobs/index.js';
import { providers } from './providers/index.js';
import { createChecks, knowledge } from './knowledge/index.js';
import { createScenarioService, createSearchService, scenarios } from './scenarios/index.js';

export { createSettings, type SettingsService } from './admin/index.js';
export { judgeAccessOpen, signupGate } from './identity/index.js';

/**
 * The composition root: every feature module plugs in here, one line each, in request-pipeline order.
 * Identity comes first because its sign-in check builds the request context every later route reads; the
 * settings service (module 07) is created by the kernel and shared, so identity and admin never import
 * each other.
 */
export async function registerModules(
  app: FastifyInstance,
  ctx: ModuleContext,
  settings: SettingsService,
): Promise<void> {
  await identity(app, ctx);
  await admin(app, ctx, settings);
  await catalog(app, ctx);
  const runs = createRunService(ctx);
  // Module 10's checks run after every verified save and requirement change (KNW-09).
  const checks = createChecks(ctx, runs, () => app.log);
  const versions = createVersionService(runs, checks);
  await engine(app, ctx, runs);
  await editor(app, ctx, versions);
  await knowledge(app, ctx, checks);
  const scenarioService = createScenarioService(ctx, runs, checks);
  const search = createSearchService(ctx, runs);
  await scenarios(app, ctx, { scenarios: scenarioService, search });
  // Module 09 KEY-02: workspace AI provider keys; the job runner pins and opens them (KEY-03).
  const keys = await providers(app, ctx, { crestCa: ctx.jobs.crestCa });
  await jobs(app, ctx, { runs, versions, checks, scenarios: scenarioService, search, keys });
}
