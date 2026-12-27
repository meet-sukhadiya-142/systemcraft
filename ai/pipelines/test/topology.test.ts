import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  type EdgeSpec,
  type G0Report,
  type Knowledge,
  type RequirementSpec,
  type TopologyProposal,
  topologyProposalSchema,
} from '@systemcraft/domain';
import { evaluate, validate } from '@systemcraft/engine';
import { loadDefaultKnowledge, retrieve, SAMPLE_REQUIREMENTS } from '@systemcraft/knowledge';
import { crossCheckExtraction } from '@systemcraft/quality';
import { describe, expect, it } from 'vitest';
import { topologyData, withComponentFacts } from '../src/context/topology.js';
import { loadPrompts } from '../src/prompts.js';
import { draftInputs } from '../src/proposal/inputs.js';
import { mapProposal, type MapContext } from '../src/proposal/map.js';
import { bundles, seed, type SystemId } from './helpers.js';

const loaded = loadDefaultKnowledge();
if (!loaded.ok) throw new Error('knowledge failed to load');
const k: Knowledge = loaded.knowledge;
const SCENARIO = { i1: 'i1', b3: 'flash-sale', b4: 'b4-booking', b5: 'b5-pipeline', b6: 'b6-saas' };
const proposalOf = (id: SystemId): TopologyProposal => {
  const file = new URL(`../../fixtures/topology/${SCENARIO[id]}/1.json`, import.meta.url);
  const fixture: { response: unknown } = JSON.parse(readFileSync(file, 'utf8'));
  return topologyProposalSchema.parse(fixture.response);
};

const given = (
  name: G0Report['resolved'][number]['name'],
  value: number,
  subject?: string,
): G0Report['resolved'][number] => ({
  name,
  value,
  unit: 'rps',
  span: null,
  origin: 'user',
  ...(subject === undefined ? {} : { subject }),
});
const GIVEN: Record<SystemId, G0Report['resolved']> = {
  i1: [],
  b3: [
    given('rateLimitRps', 5000, 'payments.checkout'),
    given('sendRatePerSec', 6000, 'notifications.email'),
  ],
  b4: [
    given('rateLimitRps', 1000, 'payments.checkout'),
    given('rateLimitRps', 20, 'integration.third_party'),
    given('sendRatePerSec', 500, 'notifications.email'),
  ],
  b5: [given('recordsPerFile', 10_000)],
  b6: [
    given('rateLimitRps', 100, 'billing.subscriptions'),
    given('rateLimitRps', 500, 'integration.webhooks'),
  ],
};

const sample = (id: SystemId) => SAMPLE_REQUIREMENTS[id.toUpperCase()];
const contextOf = (id: SystemId, resolved = GIVEN[id]): MapContext => {
  const doc = seed(id);
  const requirement = sample(id);
  const context = retrieve(
    {
      task: 'topology',
      traits: requirement?.traits ?? [],
      capabilities: requirement?.spec.capabilities.map((c) => c.id) ?? [],
      domain: requirement?.spec.domain ?? 'generic',
      scaleBand: 'M',
      variants: [],
      dimensions: [],
      cardIds: [],
    },
    k,
  );
  return {
    base: { id: doc.id, name: doc.name, settings: doc.settings },
    workload: doc.workload,
    constraints: doc.constraints,
    inputOrigins: { '/workload/rps': 'draft' },
    resolved,
    capabilities: requirement?.spec.capabilities.map((c) => c.id) ?? [],
    catalog: bundles.catalog,
    // Exactly what a call supplies, so an answer citing anything else fails here as it would in a job.
    retrieved: withComponentFacts(context, k, bundles.catalog),
  };
};

const mapped = (
  id: SystemId,
  change?: (p: TopologyProposal) => void,
  resolved?: G0Report['resolved'],
) => {
  const proposal = proposalOf(id);
  change?.(proposal);
  return mapProposal(proposal, contextOf(id, resolved));
};
const docOf = (id: SystemId) => {
  const result = mapped(id);
  if (result.status !== 'ok') throw new Error(JSON.stringify(result));
  return result;
};
const issuesOf = (result: ReturnType<typeof mapProposal>) =>
  result.status === 'invalid' ? result.issues : [];

/** What the model chooses about an edge. Shares, weights and payloads that no pattern presets are left out. */
const structure = (edges: readonly EdgeSpec[]) =>
  edges
    .map(({ id, source, target, mode, carries, batchUnit, classMap }) => ({
      id,
      source,
      target,
      mode,
      carries,
      batchUnit,
      classMap,
    }))
    .sort((a, b) => (a.id < b.id ? -1 : 1));

it('a component without a card gets the facts of the pattern its rules use, not of one that mentions it', () => {
  const nothing = {
    task: 'topology' as const,
    traits: [],
    capabilities: [],
    domain: 'generic' as const,
    scaleBand: 'M' as const,
    variants: [],
    dimensions: [],
    cardIds: [],
  };
  const factsOf = (id: string) => {
    const variants = bundles.catalog.variants.filter((v) => v.id === id);
    const { facts } = withComponentFacts(retrieve(nothing, k), k, { variants });
    return new Set(facts.map((f) => f.cardId));
  };
  // A home-made job scheduler names a schedule too, and comes first by name.
  expect(factsOf('search.opensearch')).toEqual(new Set(['search']));
  // A schedule is drawn as a client, and keeps the facts about schedules.
  expect(factsOf('client.web')).toEqual(new Set(['client', 'scheduler-worker']));
  // Any card is better than none.
  expect(factsOf('pubsub.sns')).toEqual(new Set(['pubsub', 'async-notifications']));
});

describe('AIA-03 proposal mapping', () => {
  it.each(['i1', 'b3', 'b4', 'b5', 'b6'] as const)(
    'AIA-FR-05 the %s proposal maps to the reference edges and passes V1–V11',
    (id) => {
      const { doc } = docOf(id);
      expect(structure(doc.edges)).toEqual(structure(seed(id).edges));
      expect(validate({ doc }, bundles).filter((i) => i.severity === 'error')).toEqual([]);
    },
  );

  it('batchUnit file without recordsPerFile is a clarification, not a guess', () => {
    // The palette has no batch source since D-47; the rule stays for one that has.
    const client = bundles.catalog.variants.find((v) => v.id === 'client.web')!;
    const files = { ...client, id: 'source.batch', family: 'source' };
    const proposal = proposalOf('b5');
    Object.assign(proposal.nodes[0]!, { type: 'source', variant: 'source.batch' });
    proposal.edges[0]!.batchUnit = 'file';
    const context = contextOf('b5', []);
    const catalog = { variants: [...context.catalog.variants, files] };
    expect(mapProposal(proposal, { ...context, catalog })).toEqual({
      status: 'missing_inputs',
      requiredInputs: [{ name: 'recordsPerFile' }],
    });
  });

  it.each([
    ['b3', ['payments.checkout']],
    ['b4', ['payments.checkout', 'integration.third_party']],
  ] as const)('%s asks for each provider limit nobody gave, and for whom', (id, subjects) => {
    const result = mapped(id, undefined, []);
    if (result.status !== 'missing_inputs') throw new Error(result.status);
    expect(result.requiredInputs.filter((r) => r.name === 'rateLimitRps')).toEqual(
      subjects.map((subject) => ({ name: 'rateLimitRps', subject })),
    );
    const spec: RequirementSpec = {
      domain: 'generic',
      summary: 's',
      capabilities: [],
      stated: [],
      unmapped: [],
      assumptions: [],
    };
    const profile = k.profiles.find((p) => p.domain === 'generic');
    if (!profile) throw new Error('no profile');
    const report = crossCheckExtraction('A shop at 100 RPS for $500 a month', spec, {
      answers: null,
      profile,
      requiredInputs: result.requiredInputs,
      clarificationId: 'clr_aaaaaaaaaaaaaaaa',
    });
    expect(report.clarification?.items.map((i) => i.itemId)).toEqual(
      expect.arrayContaining(subjects.map((s) => `missing_required:rateLimitRps:${s}`)),
    );
  });

  it('files have the size the text gives them, where users open them and nowhere else', () => {
    /** The web app with photos in a bucket, read by a CDN or by the service. */
    const sizes = (by: 'cdn' | 'app' | 'worker', value: number | null = 80) => {
      const result = mapped(
        'i1',
        (p) => {
          const like = p.nodes.find((n) => n.id === 'app')!;
          const node = (id: string, type: string, variant: string) =>
            p.nodes.push({ ...like, id, type, variant, label: id, qualitative: {} });
          const edge = (
            source: string,
            target: string,
            mode: 'sync' | 'async',
            carries: 'reads' | 'writes',
          ) => p.edges.push({ source, target, mode, carries, purpose: 'Photos' });
          node('photos', 'objectStorage', 'objectStorage.s3');
          if (by === 'cdn') {
            node('edge', 'cdn', 'cdn.cloudfront');
            edge('client', 'edge', 'sync', 'reads');
            edge('edge', 'photos', 'sync', 'reads');
            edge('app', 'photos', 'sync', 'writes');
          } else if (by === 'app') edge('app', 'photos', 'sync', 'reads');
          else {
            node('q', 'queue', 'queue.sqs');
            node('resize', 'worker', 'worker.fargate');
            edge('app', 'q', 'async', 'writes');
            edge('q', 'resize', 'async', 'writes');
            edge('resize', 'photos', 'sync', 'writes');
          }
        },
        value === null ? [] : [given('filePayloadKB', value)],
      );
      if (result.status !== 'ok') throw new Error(JSON.stringify(result));
      return Object.fromEntries(
        result.doc.edges.flatMap((e, i) =>
          e.payloadKB === undefined
            ? []
            : [
                [
                  `${e.source}>${e.target}`,
                  [e.payloadKB, result.inputOrigins[`/edges/${i}/payloadKB`]],
                ],
              ],
        ),
      );
    };
    expect(sizes('cdn')).toEqual({ 'client>edge': [80, 'user'], 'edge>photos': [80, 'user'] });
    // Without a CDN they leave by the entrance.
    expect(sizes('app')).toEqual({ 'client>gw': [80, 'user'], 'app>photos': [80, 'user'] });
    expect(sizes('worker')).toEqual({});
    expect(sizes('cdn', null)).toEqual({});
  });

  it('records a worker collects are assumed 100 to a file, and only where that can be', () => {
    /** The booking design, with a log of its requests kept in object storage. */
    const itemsPerFile = (stores: 'many_per_file' | 'one_per_file' | undefined, fed = true) => {
      const result = mapped('i1', (p) => {
        const like = p.nodes.find((n) => n.id === 'app')!;
        const node = (id: string, type: string, variant: string) =>
          p.nodes.push({ ...like, id, type, variant, label: id, qualitative: {} });
        node('logq', 'queue', 'queue.sqs');
        node('writer', 'worker', 'worker.fargate');
        node('files', 'objectStorage', 'objectStorage.s3');
        const edge = (source: string, target: string, mode: 'sync' | 'async', more = {}) =>
          p.edges.push({ source, target, mode, carries: 'writes', purpose: 'Log', ...more });
        const kept = stores === undefined ? {} : { stores };
        if (fed) edge('app', 'logq', 'async');
        if (fed) edge('logq', 'writer', 'async');
        else edge('app', 'writer', 'async');
        edge('writer', 'files', 'sync', kept);
      });
      if (result.status !== 'ok') throw new Error(JSON.stringify(result));
      const at = result.doc.edges.findIndex((e) => e.target === 'files');
      return [result.doc.edges[at]?.itemsPerFile, result.inputOrigins[`/edges/${at}/itemsPerFile`]];
    };
    expect(itemsPerFile('many_per_file')).toEqual([100, 'assumed']);
    // Photos and documents are files of their own, and in doubt everything is: that costs more.
    expect(itemsPerFile('one_per_file')).toEqual([undefined, undefined]);
    expect(itemsPerFile(undefined)).toEqual([undefined, undefined]);
    expect(itemsPerFile('many_per_file', false)).toEqual([undefined, undefined]);
  });

  it('a cache the caller fills itself is only read when the writes go somewhere else too', () => {
    const carriesOf = (change: (p: TopologyProposal) => void) => {
      const result = mapped('i1', change);
      if (result.status !== 'ok') throw new Error(JSON.stringify(result));
      return result.doc.edges.find((e) => e.target === 'cache')?.carries;
    };
    const toCache = (p: TopologyProposal) => p.edges.find((e) => e.target === 'cache')!;
    expect(carriesOf((p) => void (toCache(p).carries = 'both'))).toBe('reads');
    // The writes would be lost, so this stays an error for the model to repair.
    expect(
      carriesOf((p) => {
        toCache(p).carries = 'both';
        p.edges = p.edges.filter((e) => !(e.source === 'app' && e.target === 'db'));
      }),
    ).toBe('both');
    // A write-through cache forwards them.
    expect(
      carriesOf((p) => {
        toCache(p).carries = 'both';
        p.nodes.find((n) => n.id === 'cache')!.qualitative = { writePolicy: 'write-through' };
      }),
    ).toBe('both');
  });

  it('AIA-10 · a size the requirement gives calls to outside services goes on those calls only', () => {
    const sized = (subject?: string) => {
      const result = mapped('b4', undefined, [...GIVEN.b4, given('callPayloadKB', 40, subject)]);
      if (result.status !== 'ok') throw new Error(JSON.stringify(result));
      const { doc, inputOrigins } = result;
      return doc.edges.flatMap((e, i) =>
        e.payloadKB === undefined
          ? []
          : [[e.target, e.payloadKB, inputOrigins[`/edges/${i}/payloadKB`]]],
      );
    };
    expect(sized('integration.third_party')).toEqual([['hotel', 40, 'user']]);
    expect(new Set(sized().map(([target]) => target))).toEqual(new Set(['pay', 'hotel']));
    expect(docOf('b4').doc.edges.some((e) => e.payloadKB !== undefined)).toBe(false);
  });

  it('D-47 · what the palette has no part for is drawn with one it has, and says what it stands for', () => {
    const { doc } = docOf('b4');
    const drawn = (id: string) => {
      const { variant, standsFor } = doc.nodes.find((n) => n.id === id)!;
      return [variant, standsFor];
    };
    expect(['pay', 'hotel', 'saga', 'cron', 'ses', 'api'].map(drawn)).toEqual([
      ['compute.fargate', 'payment'],
      ['compute.fargate', 'third_party'],
      ['serverless.lambda', 'workflow'],
      ['client.web', 'schedule'],
      ['pubsub.sns', undefined],
      ['compute.fargate', undefined],
    ]);
    const result = evaluate({ doc }, bundles);
    if (!result.valid) throw new Error('invalid');
    // The schedule runs once a minute, and every run is work to do.
    const jobs = result.regimes.baseline.nodes['jobs']!.offered;
    expect(jobs).toMatchObject({ readRps: 0, writeRps: expect.closeTo(1 / 60, 4) });
  });

  it('a typed limit reaches its own provider with the origin G0 gave it', () => {
    const { doc, inputOrigins } = docOf('b4');
    const result = evaluate({ doc }, bundles);
    if (!result.valid) throw new Error('invalid');
    const limit = (id: string) => result.regimes.baseline.nodes[id]?.capacity['cpu'];
    expect([limit('pay'), limit('hotel')]).toEqual([1000, 20]);
    const index = doc.nodes.findIndex((n) => n.id === 'pay');
    expect(inputOrigins[`/nodes/${index}/config/cpuMsPerRequest`]).toBe('user');
    expect(inputOrigins['/workload/rps']).toBe('draft');
  });

  it('a pattern preset is expanded by code and marked assumed', () => {
    const { doc, inputOrigins } = (() => {
      const result = mapped('b3', (p) => {
        const edge = p.edges.find((e) => e.source === 'orderw' && e.target === 'pay');
        if (edge) edge.patternId = 'idempotency-keys';
      });
      if (result.status !== 'ok') throw new Error(JSON.stringify(result));
      return result;
    })();
    const at = doc.edges.findIndex((e) => e.source === 'orderw' && e.target === 'pay');
    expect(doc.edges[at]?.retry).toEqual({ maxRetries: 2, failureRate: 0.01 });
    expect(inputOrigins[`/edges/${at}/retry/failureRate`]).toBe('assumed');
    expect(doc.nodes.find((n) => n.id === 'orderw')?.policies).toMatchObject({ idempotent: true });
  });

  it.each<[string, (p: TopologyProposal) => void, string, string]>([
    [
      'an unretrieved pattern',
      (p) => void (p.edges[0]!.patternId = 'hot-key-sharding'),
      '/edges/0/patternId',
      'E_VALIDATION',
    ],
    [
      'an unsupplied fact',
      (p) => void (p.nodes[0]!.rationale.factIds[0] = 'made-up'),
      '/nodes/0/rationale/factIds/0',
      'E_VALIDATION',
    ],
    [
      'a sizing setting',
      (p) => void (p.nodes[6]!.qualitative = { replicas: 'many' }),
      '/nodes/6/qualitative',
      'E_VALIDATION',
    ],
    [
      'an unknown enum value',
      (p) => void (p.nodes[6]!.qualitative = { isolation: 'mixed' }),
      '/nodes/6/qualitative/isolation',
      'E_VALIDATION',
    ],
    [
      'a variant of another type',
      (p) => void (p.nodes[0]!.type = 'cache'),
      '/nodes/0/variant',
      'E_UNKNOWN_VARIANT',
    ],
    [
      'an edge to nowhere',
      (p) => void (p.edges[0]!.target = 'ghost'),
      '/edges/0/target',
      'E_DANGLING_EDGE',
    ],
  ])('%s is a G1 error', (_name, change, field, code) => {
    expect(issuesOf(mapped('b6', change))).toEqual([
      expect.objectContaining({ field, code, ruleId: 'G1' }),
    ]);
  });

  it('a file unit without a batch source is dropped, not asked about', () => {
    const uploads = mapped('b4', (p) => void (p.edges[0]!.batchUnit = 'file'));
    expect(uploads).toEqual(docOf('b4'));
  });

  it('a pattern label that fits none of its edges is dropped, and adds no figures', () => {
    const plain = docOf('b6');
    const labelled = mapped('b6', (p) => void (p.edges[0]!.patternId = 'metering-pipeline'));
    expect(labelled).toEqual(plain);
  });

  it('what a MUST rule requires is applied even when the model cites no pattern', () => {
    const { doc } = docOf('b4');
    const node = (id: string) => doc.nodes.find((n) => n.id === id);
    expect(node('hotelw')?.policies).toMatchObject({
      circuitBreaker: true,
      idempotent: true,
      retries: { max: 2, backoff: true },
    });
    expect(node('ses')?.config['emailSubscribers']).toBe(1);
    // Only policies and limits: a pattern's traffic figures need the model to name it.
    expect(doc.edges.every((e) => e.retry === undefined)).toBe(true);
  });

  it('IDs become slugs, stay unique and keep their edges', () => {
    const result = mapped('i1', (p) => {
      const rename = (from: string, to: string) => {
        for (const n of p.nodes) if (n.id === from) n.id = to;
        for (const e of p.edges) {
          if (e.source === from) e.source = to;
          if (e.target === from) e.target = to;
        }
      };
      rename('app', 'App Service!');
      rename('db', 'app service');
    });
    if (result.status !== 'ok') throw new Error(JSON.stringify(result));
    expect(result.doc.nodes.map((n) => n.id)).toEqual(
      expect.arrayContaining(['app-service', 'app-service-2']),
    );
    expect(result.doc.edges.map((e) => e.id)).toContain('app-service__app-service-2');
  });
});

describe('AIA-03 topology prompt', () => {
  it('carries the retrieved context, enum settings only and at most two examples', () => {
    const requirement = sample('b6');
    if (!requirement) throw new Error('no sample');
    const doc = seed('b6');
    const retrieved = retrieve(
      {
        task: 'topology',
        traits: requirement.traits,
        capabilities: requirement.spec.capabilities.map((c) => c.id),
        domain: 'saas',
        scaleBand: 'M',
        variants: [],
        dimensions: [],
        cardIds: [],
      },
      k,
    );
    const data = topologyData(
      requirement.spec,
      {
        capabilities: requirement.spec.capabilities.map((c) => ({ ...c, predicateId: 'p' })),
        traits: requirement.traits,
      },
      retrieved,
      doc,
      bundles.catalog,
    );
    const app = data.components.find((c) => c.variant === 'compute.fargate');
    expect(app?.qualitative).toEqual({
      arch: ['x86', 'arm64'],
      isolation: ['silo', 'pool', 'bridge'],
    });
    expect(data.examples.length).toBeLessThanOrEqual(2);
    const prompt = loadPrompts(fileURLToPath(new URL('../prompts', import.meta.url))).build(
      'topology',
      data,
    );
    expect(prompt.promptVersion).toBe('topology@v1');
    // Four characters a token: well inside the 100,000-token gate.
    expect(JSON.stringify(prompt.messages).length / 4).toBeLessThan(50_000);
  });
});

describe('draft inputs', () => {
  const report = (status: G0Report['status']): G0Report => ({
    spans: [],
    resolved: [
      given('rps', 700),
      given('budgetUsd', 900),
      given('rateLimitRps', 50, 'payments.checkout'),
    ],
    assumed: [
      { pointer: '/workload/readShare', value: 0.8, origin: 'profile_default' },
      { pointer: '/workload/payloadKB', value: 2, origin: 'profile_default' },
      { pointer: '/constraints/maxLatencyMs', value: 200, origin: 'profile_default' },
      { pointer: '/constraints/feasibilityMode', value: 'no_critical', origin: 'profile_default' },
    ],
    missing: [],
    conflicts: [],
    status,
    clarification: null,
  });

  it('are G0’s values, each with its origin', () => {
    expect(draftInputs(report('pass'))).toEqual({
      workload: { rps: 700, readShare: 0.8, payloadKB: 2 },
      constraints: { monthlyBudgetUsd: 900, maxLatencyMs: 200, feasibilityMode: 'no_critical' },
      inputOrigins: {
        '/workload/rps': 'user',
        '/constraints/monthlyBudgetUsd': 'user',
        '/workload/readShare': 'profile_default',
        '/workload/payloadKB': 'profile_default',
        '/constraints/maxLatencyMs': 'profile_default',
        '/constraints/feasibilityMode': 'profile_default',
      },
    });
  });

  it('do not exist while a question is open', () => {
    expect(draftInputs(report('needs_confirmation'))).toBeNull();
  });
});
