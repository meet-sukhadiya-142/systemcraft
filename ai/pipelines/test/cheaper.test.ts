import {
  type ArchitectureDoc,
  type LlmCallRequest,
  type LlmPort,
  topologyProposalSchema,
  type TopologyProposal,
} from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import { savings } from '@systemcraft/optimizer';
import { describe, expect, it, vi } from 'vitest';
import { nameOf } from '../src/proposal/palette.js';
import { drafted } from './drafts.js';
import { bundles, noPolicy, seed } from './helpers.js';

// Whole designs are sized here, several a test: about a second each, and several times that on a busy CI machine.
vi.setConfig({ testTimeout: 60_000 });

// AIA-11 · a draft over its budget is made cheaper, by code or by a second look of the model. Neither may lose anything
// the first design provides.

const FOUR = { remaining: { llmCalls: 4, repairs: 2, searchEvaluations: 0 } };
const costOf = (doc: ArchitectureDoc): number => {
  const result = evaluate({ doc }, bundles);
  if (!result.valid || result.cost.status !== 'AVAILABLE') throw new Error('not priced');
  return result.cost.totalMicroUsd;
};
const isSecondLook = (r: LlmCallRequest<unknown>) =>
  r.task === 'topology' && r.messages.some((m) => m.content.includes('"cheaper":{'));

/** The port of the fixtures, with the second look's answer changed. */
const answering =
  (change: (p: TopologyProposal) => void) =>
  (port: LlmPort): LlmPort => ({
    call: <T>(request: LlmCallRequest<T>) => {
      if (!isSecondLook(request)) return port.call(request);
      return port.call({
        ...request,
        schema: {
          safeParse: (value: unknown) => {
            const answer = topologyProposalSchema.parse(structuredClone(value));
            change(answer);
            return request.schema.safeParse(answer);
          },
        },
      });
    },
  });
const without = (p: TopologyProposal, ...ids: string[]) => {
  p.nodes = p.nodes.filter((n) => !ids.includes(n.id));
  p.edges = p.edges.filter((e) => !ids.includes(e.source) && !ids.includes(e.target));
};
const setting = (p: TopologyProposal, id: string, qualitative: Record<string, string | boolean>) =>
  void (p.nodes.find((n) => n.id === id)!.qualitative = qualitative);

const original = drafted('b4-booking').then((d) => d.proposals[0]!);

describe('AIA-11 the second look at a draft over its budget', () => {
  it('uses a cheaper design that provides everything the first one did', async () => {
    const { outcome, proposals, requests, events } = await drafted('b4-booking', undefined, FOUR);
    expect(outcome.status).toBe('succeeded');
    expect(requests.filter(isSecondLook)).toHaveLength(1);
    expect(proposals).toHaveLength(1);
    const [now] = proposals;
    const before = (await original).proposedVersionDoc;
    const doc = now!.proposedVersionDoc;
    expect(costOf(doc)).toBeLessThan(costOf(before) * 0.95);
    const names = (d: ArchitectureDoc) => new Set(d.nodes.map(nameOf));
    expect([...names(before)].filter((n) => !names(doc).has(n))).toEqual(['apiGateway.rest']);
    expect(now!.checks.find((c) => c.gate === 'G4')).toMatchObject({ status: 'pass' });
    expect(now!.diffSummary).toMatch(
      /made cheaper with every must-have still covered: \$[\d,]+ a month instead of \$[\d,]+/,
    );
    expect(events.some((e) => e.type === 'stage' && e.data.stage === 'cheaper')).toBe(true);
  });

  it.each<[string, (p: TopologyProposal) => void]>([
    ['without the search index', (p) => without(p, 'search')],
    ['without the payment provider', (p) => without(p, 'payq', 'payw', 'pay')],
    ['without the hotel provider', (p) => without(p, 'hotel')],
    ['without the email', (p) => without(p, 'ses')],
    ['without the approval workflow', (p) => without(p, 'saga', 'hotelq', 'hotelw', 'hotel')],
    ['without the scheduled jobs', (p) => without(p, 'cron', 'jobs')],
    ['without the uploaded media', (p) => without(p, 'media')],
    [
      'without the web firewall',
      (p) => {
        without(p, 'waf');
        for (const source of ['cdn', 'partner'])
          p.edges.push({
            source,
            target: 'lb',
            mode: 'sync',
            carries: 'both',
            purpose: 'Requests.',
          });
      },
    ],
    ['with one database in one zone', (p) => setting(p, 'db', { deployment: 'singleAz' })],
    ['without dead-letter queues', (p) => setting(p, 'mailq', { dlq: false })],
    [
      'with payments only a schedule starts',
      (p) => {
        p.edges.find((e) => e.target === 'payq')!.source = 'jobs';
      },
    ],
    ['that is not a valid design', (p) => void (p.edges[0]!.target = 'ghost')],
    ['with a component that does not exist', (p) => void (p.nodes[0]!.variant = 'client.magic')],
  ])('never uses a cheaper design %s', async (_name, change) => {
    const { outcome, proposals } = await drafted('b4-booking', answering(change), FOUR);
    expect(outcome.status).toBe('succeeded');
    const [kept] = proposals;
    expect(kept!.proposedVersionDoc).toEqual((await original).proposedVersionDoc);
    expect(kept!.inputOrigins).toEqual((await original).inputOrigins);
    expect(kept!.diffSummary).toContain('none kept everything this one provides');
  });

  it('a repeated or barely cheaper design changes nothing', async () => {
    const { proposals } = await drafted('flash-sale', undefined, FOUR);
    const first = (await drafted('flash-sale')).proposals[0]!;
    expect(proposals[0]!.proposedVersionDoc).toEqual(first.proposedVersionDoc);
  });

  it.each(['blocked', 'refused', 'error'] as const)(
    'an answer that is %s costs the first design nothing',
    async (status) => {
      const { outcome, proposals } = await drafted(
        'b4-booking',
        (port) => ({
          call: <T>(request: LlmCallRequest<T>) =>
            isSecondLook(request)
              ? Promise.resolve({
                  origin: 'fixture' as const,
                  cached: false,
                  attempt: 1,
                  usage: null,
                  costMicroUsd: 0,
                  status,
                  code: 'E_TEST',
                })
              : port.call(request),
        }),
        FOUR,
      );
      expect(outcome.status).toBe('succeeded');
      expect(proposals[0]!.proposedVersionDoc).toEqual((await original).proposedVersionDoc);
    },
  );

  it('is not asked for when it is turned off, or when there is no time left for it', async () => {
    const off = await drafted('b4-booking');
    expect(off.requests.filter(isSecondLook)).toHaveLength(0);
    const late = await drafted('b4-booking', undefined, {
      ...FOUR,
      attemptDeadline: new Date(Date.now() + 50_000).toISOString(),
    });
    expect(late.requests.filter(isSecondLook)).toHaveLength(0);
  });

  it('the model is told what costs most and what must stay', async () => {
    const { requests } = await drafted('b4-booking', undefined, FOUR);
    const text = requests
      .find(isSecondLook)!
      .messages.map((m) => m.content)
      .join('');
    const data = JSON.parse(
      text.slice(text.indexOf('<data>\n') + 7, text.lastIndexOf('\n</data>')),
    );
    expect(data.cheaper.costliest[0]).toMatchObject({ id: 'gw' });
    expect(data.cheaper.keep).toEqual(
      expect.arrayContaining(['external.payment', 'external.api', 'email.ses', 'waf.webAcl']),
    );
    expect(data.cheaper.keep).not.toContain('apiGateway.rest');
  });
});

describe('AIA-11 what code changes by itself', () => {
  const offers = (doc: ArchitectureDoc) => savings(doc, noPolicy, bundles).map((s) => s.change);
  /** I1 with a DynamoDB table in place of its database. */
  const keyValue = (change: (doc: ArchitectureDoc) => void = () => undefined) => {
    const doc = seed('i1');
    const db = doc.nodes.find((n) => n.id === 'db')!;
    delete db.tier;
    Object.assign(db, { type: 'nosql', variant: 'nosql.dynamodb', label: 'Table', config: {} });
    change(doc);
    return doc;
  };

  it('I1 meets its budget without its gateway, and no model is asked for it', async () => {
    const { proposals, requests } = await drafted('i1');
    const [p] = proposals;
    expect(requests.filter((r) => r.task === 'topology')).toHaveLength(1);
    const result = evaluate({ doc: p!.proposedVersionDoc }, bundles);
    expect(result.valid && result.verdict.overall).toBe('FEASIBLE');
    expect(p!.proposedVersionDoc.nodes.some((n) => n.variant.startsWith('apiGateway'))).toBe(false);
    // Origins are stored by position, and a component before them is gone.
    for (const pointer of Object.keys(p!.inputOrigins)) {
      const [, list, index] = pointer.split('/');
      if (list !== 'nodes' && list !== 'edges') continue;
      expect(p!.proposedVersionDoc[list][Number(index)], pointer).toBeDefined();
    }
  });

  it('PostgreSQL is offered for a table only when nothing listens to it and no function calls it', () => {
    expect(offers(keyValue())).toContain('Table on PostgreSQL');
    const heard = keyValue((doc) => {
      const { defaults } = bundles.catalog.variants.find((v) => v.id === 'worker.lambda')!;
      const relay = { id: 'relay', type: 'worker', variant: 'worker.lambda', label: 'Relay' };
      doc.nodes.push({ ...relay, config: { ...defaults } });
      doc.edges.push({
        id: 'db__relay',
        source: 'db',
        target: 'relay',
        mode: 'async',
        carries: 'writes',
      });
    });
    expect(offers(heard)).not.toContain('Table on PostgreSQL');
    const called = keyValue((doc) => {
      const app = doc.nodes.find((n) => n.id === 'app')!;
      delete app.tier;
      Object.assign(app, { type: 'serverless', variant: 'serverless.lambda', config: {} });
    });
    expect(offers(called)).not.toContain('Table on PostgreSQL');
  });

  it('capacity is booked for steady load or a slow peak, never for a spike', () => {
    const booked = 'Table with provisioned capacity';
    const peak = (multiplier: number, durationSec: number) =>
      offers(keyValue((d) => void (d.workload.peak = { multiplier, durationSec, perMonth: 8 })));
    expect(offers(keyValue())).toContain(booked);
    expect(peak(3, 7200)).toContain(booked);
    expect(peak(10, 900)).not.toContain(booked);
    expect(peak(3, 900)).not.toContain(booked);
  });

  it('what changes for callers or for the data model is left to a person', () => {
    const all = offers(seed('i1')).join('; ');
    expect(all).toContain('replaced by a load balancer');
    expect(all).not.toMatch(/queue|DynamoDB|nosql/i);
  });

  it('a provider outside the system is never changed', () => {
    const labels = seed('b4').nodes.flatMap((n) => (n.standsFor ? [n.label] : []));
    for (const change of offers(seed('b4')))
      for (const name of labels) expect(change).not.toContain(name);
  });
});
