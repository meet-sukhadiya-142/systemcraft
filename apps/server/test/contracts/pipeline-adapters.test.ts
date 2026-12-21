import { describe, expect, it } from 'vitest';
import { AppError, Knowledge, type PipelineDeps } from '@systemcraft/domain';
import { stubDeps, type JobSingletons } from '../../src/jobs/deps.js';
import { repositoryBundles } from '../support/bundles.js';

// CONTRACTS §10 check 11 at fixture level (DAILY-PLAN §1.1: a stub adapter until D3). apps/server/src/jobs/deps.ts
// implements PipelineDeps with no type assertion: tsc checks the type and ESLint's consistent-type-assertions rule
// (never, for jobs/** and packages/ai/**) the casts. Here every port is present, the startup singletons are the
// server's, and each stub refuses with the task that wires it.

type PortName = Exclude<keyof PipelineDeps, 'bundles'>;
/** `knowledge.k` is the knowledge bundle itself, not a method. */
type Members<P extends PortName> = Exclude<keyof PipelineDeps[P], 'k'>;

/** Every PipelineDeps method (CONTRACTS §8), port by port. */
const PORTS = {
  llm: ['call'],
  engine: ['run', 'validate', 'explain', 'getRun'],
  optimizer: ['sizeAll', 'applyMove', 'declareScope', 'search'],
  scenarios: ['run', 'get'],
  knowledge: ['retrieve', 'conceptCatalog', 'evaluatePredicate'],
  store: ['saveCandidate', 'saveReport', 'saveAdvisorMessage', 'saveFindings', 'saveProposal'],
  span: ['start'],
  checkpoint: ['load', 'save'],
} as const satisfies { [P in PortName]: readonly Members<P>[] };

/** Compiles only while PORTS lists every member, so a port the contract gains cannot go untested. */
type Unlisted = { [P in PortName]: Exclude<Members<P>, (typeof PORTS)[P][number]> }[PortName];
const everyMemberListed: [Unlisted] extends [never] ? true : never = true;

/** The Day 1 knowledge stand-in as a whole bundle; E4-D2-04's loader replaces it. */
async function singletons(): Promise<JobSingletons> {
  const { bundles, knowledge } = await repositoryBundles();
  return {
    bundles,
    knowledge: Knowledge.parse({
      version: knowledge.version,
      digest: knowledge.subset.digest,
      cards: knowledge.cards,
      traits: knowledge.subset.traits,
      rules: knowledge.subset.rules,
      capabilities: knowledge.subset.capabilities,
      checklist: knowledge.subset.checklist,
      dimensionSets: [],
      profiles: [],
      referenceSystems: [],
      judgement: [],
    }),
  };
}

function memberOf(deps: PipelineDeps, port: string, name: string): unknown {
  const target: unknown = Reflect.get(deps, port);
  return typeof target === 'object' && target !== null ? Reflect.get(target, name) : undefined;
}

/** What calling a stub method yields: its rejection, or what it throws for the synchronous ports. */
async function refusalOf(method: () => unknown): Promise<unknown> {
  try {
    await method();
  } catch (error) {
    return error;
  }
  throw new Error('the stub answered instead of refusing');
}

describe('Check 11 · pipeline adapters (stub adapter until E4-D3-01)', () => {
  it('provides every PipelineDeps port, with the server bundles and the knowledge bundle as the singletons', async () => {
    const shared = await singletons();
    const deps = stubDeps(shared);

    expect(everyMemberListed).toBe(true);
    expect(Object.keys(deps).sort()).toEqual([...Object.keys(PORTS), 'bundles'].sort());
    expect(deps.bundles).toBe(shared.bundles);
    expect(deps.knowledge.k).toBe(shared.knowledge);
  });

  it.each(Object.entries(PORTS))(
    'refuses every %s method with E_UNAVAILABLE naming the task that wires it',
    async (port, members) => {
      const deps = stubDeps(await singletons());
      for (const name of members) {
        const method = memberOf(deps, port, name);
        expect(typeof method, `${port}.${name}`).toBe('function');
        if (typeof method !== 'function') {
          continue;
        }
        const refusal = await refusalOf(() => method());
        expect(refusal).toBeInstanceOf(AppError);
        expect(refusal).toMatchObject({
          code: 'E_UNAVAILABLE',
          message: expect.stringMatching(
            new RegExp(`^${port}\\.${name} is not wired yet: it arrives with E\\d-D\\d-\\d{2}`),
          ),
        });
      }
    },
  );

  it.todo('the job runner drives runReport through the adapter (needs E4-D3-01 with E3-D4-01)');
  it.todo(
    'an Architect search interrupted after two B10-01 sizings continues in a fresh process (needs E4-D4-03 with E1-D4-04 and E3-D4-02)',
  );
});
