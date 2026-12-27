import {
  type ArchitectureDoc,
  type LlmCallRequest,
  type TopologyProposal,
  topologyProposalSchema,
} from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import { outsideCalls } from '@systemcraft/quality';
import { describe, expect, it, vi } from 'vitest';
import { withFigures } from '../src/proposal/figures.js';
import { pipeline } from './drafts.js';
import { bundles, draftHarness, draftJob, drive, fixtureLlm, seed } from './helpers.js';

// AIA-03 · the figures of a requirement reach the part they describe, and a verdict never seems to cover the others
// (evaluation of 2026-12-26, issue A2). The web app fixture stands in for the model's answer.

vi.setConfig({ testTimeout: 60_000 });

/** A draft for `text`, from the web app fixture with `change` made to its design; `repaired` answers a repair. */
async function drafted(
  text: string,
  change: (p: TopologyProposal) => void = () => undefined,
  repaired = change,
) {
  const { llm, requests } = fixtureLlm('i1');
  const harness = draftHarness({
    call: <T>(request: LlmCallRequest<T>) =>
      llm.call({
        ...request,
        schema: {
          safeParse: (value: unknown) => {
            if (request.task !== 'topology') return request.schema.safeParse(value);
            const p = topologyProposalSchema.parse(structuredClone(value));
            (request.repair ? repaired : change)(p);
            return request.schema.safeParse(p);
          },
        },
      }),
  });
  const { outcome } = await drive(pipeline, draftJob(text), harness.deps);
  const [proposal] = harness.proposals;
  if (!proposal) throw new Error(JSON.stringify(outcome));
  const { proposedVersionDoc: doc, diffSummary, inputOrigins, checks } = proposal;
  const result = evaluate({ doc }, bundles);
  if (!result.valid) throw new Error('invalid');
  const report = harness.reports[0]!.narrative.segments.flatMap((s) =>
    s.kind === 'text' ? [s.text] : [],
  ).join('');
  const topology = requests.filter((r) => r.task === 'topology');
  return { doc, diffSummary, inputOrigins, checks, result, report, topology };
}
type Node = TopologyProposal['nodes'][number];
const add = (p: TopologyProposal, id: string, label: string, type: string, variant: string) =>
  p.nodes.push({
    ...p.nodes.find((n) => n.id === 'app')!,
    ...({ id, label, type, variant, qualitative: {} } as Partial<Node>),
  });
const link = (p: TopologyProposal, source: string, target: string, mode: 'sync' | 'async') =>
  p.edges.push({
    source,
    target,
    mode,
    carries: 'both',
    purpose: 'Asks',
    traffic: 'every_request',
  });

const LOAN =
  'Loan app, 40 RPS, 80% reads, 75% cache hit ratio, $15,000 a month, 2 KB payload. It calls three outside services one after another: a credit bureau that takes 450 ms, a fraud check that takes 350 ms and a bank account check that takes 200 ms. The customer waits on screen, so the decision must come back within 900 ms. Each provider is limited to 5,000 RPS.';
const SERVICES = [
  ['bank', 'Bank account check'],
  ['credit', 'Credit bureau'],
  ['fraud', 'Fraud check'],
] as const;

describe('the response times of outside services', () => {
  const inline = (p: TopologyProposal) => {
    for (const [id, label] of SERVICES) {
      add(p, id, label, 'external', 'external.api');
      link(p, 'app', id, 'sync');
    }
  };

  it('are on the service they were given for, and add up when one follows another', async () => {
    const { doc, result, report, inputOrigins, topology, diffSummary } = await drafted(
      LOAN,
      inline,
    );
    const time = (id: string) => doc.nodes.find((n) => n.id === id)!.config['ioOverheadMs'];
    expect(['credit', 'fraud', 'bank'].map(time)).toEqual([450, 350, 200]);
    const at = doc.nodes.findIndex((n) => n.id === 'credit');
    expect(inputOrigins[`/nodes/${at}/config/ioOverheadMs`]).toBe('draft');
    // 450 + 350 + 200 ms before anything of its own: the 900 ms cannot be met, and the draft says so.
    expect(Number(result.regimes.baseline.latency.e2eMs)).toBeGreaterThan(1000);
    expect(result.verdict.overall).toBe('INFEASIBLE');
    expect(report).toContain('does not meet every target');
    expect(diffSummary).not.toContain('Not used');
    // The model learns who they are and how they are called, never how long they take.
    const asked = topology[0]!.messages[1]!.content;
    expect(asked).toContain('“credit bureau”');
    expect(asked).toContain('one after another');
    expect(asked).not.toContain('450');
  });

  it('behind a queue go back once, and the draft says so when they stay there', async () => {
    const queued = (p: TopologyProposal) => {
      inline(p);
      p.edges = p.edges.filter((e) => !SERVICES.some(([id]) => id === e.target));
      add(p, 'jobs', 'Jobs', 'queue', 'queue.sqs');
      add(p, 'worker', 'Worker', 'worker', 'worker.fargate');
      link(p, 'app', 'jobs', 'async');
      link(p, 'jobs', 'worker', 'async');
      for (const [id] of SERVICES) link(p, 'worker', id, 'sync');
    };
    const stays = await drafted(LOAN, queued);
    expect(stays.topology.length).toBeGreaterThan(1);
    expect(stays.diffSummary).toContain('somebody waits for the answer, but the design asks');
    expect(stays.report).not.toContain('meets every target');
    expect(stays.checks).toContainEqual({ gate: 'G0', status: 'warn' });
    const fixed = await drafted(LOAN, queued, inline);
    expect(fixed.diffSummary).not.toContain('somebody waits');
  });
});

describe('a load that comes in one go', () => {
  const LOAD =
    'Stock app, 120 RPS, 80% reads, 75% cache hit ratio, $15,000 a month, 2 KB payload, 300 ms. Every night 40 million records arrive in files of 2,000 records and must be loaded within 3 hours. It takes 8 ms to process one record.';
  const loading = (p: TopologyProposal) => {
    const store = p.nodes.find((n) => n.type === 'rdbms')!.id;
    add(p, 'files', 'Supplier files', 'client', 'source.batch');
    p.nodes.at(-1)!.type = bundles.catalog.variants.find((v) => v.id === 'source.batch')!
      .family as Node['type'];
    add(p, 'intake', 'File queue', 'queue', 'queue.sqs');
    add(p, 'loader', 'Loader', 'worker', 'worker.fargate');
    link(p, 'files', 'intake', 'async');
    Object.assign(p.edges.at(-1)!, { batchUnit: 'file', carries: 'writes', traffic: undefined });
    delete p.edges.at(-1)!.traffic;
    link(p, 'intake', 'loader', 'async');
    link(p, 'loader', store, 'sync');
    for (const e of p.edges.slice(-2)) Object.assign(e, { carries: 'writes' });
  };

  it('is in the workload, reaches the workers record by record and sizes them', async () => {
    const { doc, result, diffSummary } = await drafted(LOAD, loading);
    expect(doc.workload.batch).toEqual({
      records: 40e6,
      windowSec: 10_800,
      runsPerMonth: 30,
      recordsPerFile: 2000,
    });
    const loader = doc.nodes.find((n) => n.id === 'loader')!;
    expect(loader.config['cpuMsPerRequest']).toBe(8);
    const { nodes, queues } = result.regimes.baseline;
    // 20,000 files in 3 hours, 2,000 records each.
    expect(nodes['loader']!.offered.writeRps).toBeCloseTo(3703.7, 0);
    expect(queues['intake']!.drainRateMps * 2000).toBeGreaterThan(3703.7);
    expect(Number(nodes['intake']!.utilisation['batchWindow'])).toBeLessThanOrEqual(0.95);
    expect(diffSummary).not.toContain('Not used');
  });

  it('that nothing receives is said on the draft, and no verdict covers it', async () => {
    const { report, diffSummary, checks } = await drafted(LOAD);
    expect(diffSummary).toContain('nothing in the design receives it');
    expect(diffSummary).toContain('“40 million records”');
    expect(report).toContain('not every figure of your text');
    expect(report).not.toContain('meets every target');
    expect(checks).toContainEqual({ gate: 'G0', status: 'warn' });
  });
});

it('a figure nothing reads is named, and the verdict does not claim it', async () => {
  const base =
    'Web app at 1,000 RPS, 80% reads, 75% cache hit ratio, $15,000 a month, 2 KB, 300 ms';
  const all = await drafted(base);
  expect(all.report).toContain('This draft meets every target the engine checks.');
  expect(all.checks.map((c) => c.gate)).not.toContain('G0');
  const some = await drafted(`${base}. It serves 25,000 warehouses.`);
  expect(some.diffSummary).toContain('Not used from your text: “25,000 warehouses”.');
  expect(some.report).not.toContain('meets every target');
});

it('a loader that only tells the warehouse to fetch files still handles files', () => {
  const doc: ArchitectureDoc = seed('b5');
  const figures = { outside: outsideCalls('') };
  const placed = withFigures({ doc, inputOrigins: {} }, figures, bundles.catalog);
  expect(placed.doc.edges).toEqual(doc.edges);
});

describe('what a draft costs without being asked for it (A6)', () => {
  // Leaderboard traffic: a firewall is billed by the request.
  const BUSY =
    'Game leaderboard at 6,000 RPS, 80% reads, 75% cache hit ratio, 2 KB payload, 300 ms';
  const guarded = (p: TopologyProposal) => {
    const [first] = p.edges.filter((e) => e.source === 'client');
    add(p, 'guard', 'Firewall', 'waf', 'waf.webAcl');
    p.edges = p.edges.filter((e) => e !== first);
    link(p, 'client', 'guard', 'sync');
    link(p, 'guard', first!.target, 'sync');
    for (const e of p.edges.slice(-2)) delete e.traffic;
  };
  const has = (doc: ArchitectureDoc) => doc.nodes.some((n) => n.variant === 'waf.webAcl');

  it('a firewall nobody asked for goes when the draft is over its budget, and the draft says so', async () => {
    const { doc, diffSummary, result } = await drafted(`${BUSY}, $2,500 a month`, guarded);
    expect(has(doc)).toBe(false);
    expect(diffSummary).toContain('Firewall left out, because your text asks for none');
    // Users still reach the system, by the way the firewall was on.
    expect(result.regimes.baseline.nodes['app']!.offered.readRps).toBeCloseTo(4800, 0);
  });

  it('it stays when there is money for it', async () => {
    const { doc, diffSummary } = await drafted(`${BUSY}, $90,000 a month`, guarded);
    expect(has(doc)).toBe(true);
    expect(diffSummary).not.toContain('left out');
  });

  it.each([
    'It must be protected against attacks.',
    'We need a WAF.',
    'Security matters most.',
    'Bots must be kept out.',
  ])('it stays when the text asks for it: %s', async (text) => {
    const { doc } = await drafted(`${BUSY}, $2,500 a month. ${text}`, guarded);
    expect(has(doc)).toBe(true);
  });

  it('"every part below 70%" sizes the draft for it', async () => {
    const { doc, result, diffSummary, inputOrigins } = await drafted(
      `${BUSY}, $90,000 a month. Every part must stay below 70% load.`,
    );
    expect(doc.constraints.feasibilityMode).toBe('healthy_only');
    expect(inputOrigins['/constraints/feasibilityMode']).toBe('draft');
    expect(diffSummary).not.toContain('70%');
    for (const [id, { rho }] of Object.entries(result.regimes.baseline.nodes))
      if (typeof rho === 'number') expect(rho, id).toBeLessThanOrEqual(0.7);
  });
});

describe('work on the side (evaluation of 2026-12-27)', () => {
  const AUCTION =
    'Auctions on the web, 2,000 RPS, 70% reads, 75% cache hit ratio, 1 KB payload, 200 ms, $90,000 a month. One famous lot takes 20% of all bids.';
  const mailing = (p: TopologyProposal) => {
    add(p, 'mailq', 'Email queue', 'queue', 'queue.sqs');
    add(p, 'mailer', 'Mailer', 'worker', 'worker.lambda');
    add(p, 'ses', 'Email provider', 'email', 'email.ses');
    link(p, 'app', 'mailq', 'async');
    link(p, 'mailq', 'mailer', 'async');
    link(p, 'mailer', 'ses', 'async');
    for (const e of p.edges.slice(-3)) {
      delete e.traffic;
      e.carries = 'writes';
    }
  };
  const mails = async (text: string) => {
    const { result } = await drafted(text, mailing);
    return result.regimes.baseline.nodes['mailer']!.offered.writeRps;
  };

  it('an email to the winner is not one for every bid', async () => {
    // 600 writes a second, of which the assumed 5% send somebody a message.
    expect(await mails(`${AUCTION} The winner gets an email afterwards.`)).toBeCloseTo(30, 0);
  });

  it.each(['Every bid is confirmed by email.', 'An email goes out for every bid.'])(
    'it is when the text says so: %s',
    async (more) => {
      expect(await mails(`${AUCTION} ${more}`)).toBeCloseTo(600, 0);
    },
  );

  it('the busiest item is on the table that keeps the work', async () => {
    const { doc, diffSummary } = await drafted(AUCTION, (p) => {
      const db = p.nodes.find((n) => n.id === 'db')!;
      Object.assign(db, { type: 'nosql', variant: 'nosql.dynamodb', qualitative: {} });
    });
    expect(doc.nodes.find((n) => n.id === 'db')!.config['hotKeyShare']).toBe(0.2);
    expect(diffSummary).not.toContain('Not used');
    // PostgreSQL has no such setting, and the draft says that the figure is not in it.
    expect((await drafted(AUCTION)).diffSummary).toContain('“20%”');
  });

  it('a bank nobody waits for is sent back until it is behind a queue', async () => {
    const text =
      'Accounting, 500 RPS, 75% reads, 75% cache hit ratio, 4 KB payload, 400 ms, $90,000 a month. Statements are fetched from an outside bank service that takes 450 ms and accepts 2,000 requests per second, and nobody waits for that.';
    const inline = (p: TopologyProposal) => {
      add(p, 'bank', 'Bank service', 'external', 'external.api');
      link(p, 'app', 'bank', 'sync');
    };
    const behind = (p: TopologyProposal) => {
      add(p, 'bank', 'Bank service', 'external', 'external.api');
      add(p, 'jobs', 'Bank jobs', 'queue', 'queue.sqs');
      add(p, 'fetcher', 'Fetcher', 'worker', 'worker.fargate');
      link(p, 'app', 'jobs', 'async');
      link(p, 'jobs', 'fetcher', 'async');
      link(p, 'fetcher', 'bank', 'sync');
      for (const e of p.edges.slice(-3)) Object.assign(e, { carries: 'writes', traffic: 'some' });
    };
    const { topology, result, diffSummary } = await drafted(text, inline, behind);
    expect(topology[0]!.messages[1]!.content).toContain('nobody waits for');
    expect(topology).toHaveLength(2);
    expect(topology[1]!.messages.map((m) => m.content).join('')).toContain('waited_in_vain');
    expect(Number(result.regimes.baseline.latency.e2eMs)).toBeLessThan(200);
    expect(diffSummary).not.toContain('nobody waits');
    // When it stays there, the draft says so.
    expect((await drafted(text, inline)).diffSummary).toContain('nobody waits for Bank service');
  });

  it('the work of one item goes to the worker the words name', async () => {
    const text =
      'Parcels, 300 scans per second, 10% reads, 1 KB payload, 300 ms, $90,000 a month. Two consumers read the same scans: one keeps an archive of every scan, and one scores each scan for fraud, which takes 40 ms per scan.';
    const { doc, diffSummary } = await drafted(text, (p) => {
      add(p, 'scans', 'Scans', 'stream', 'stream.kinesis');
      add(p, 'archive', 'Archive writer', 'worker', 'worker.fargate');
      add(p, 'fraud', 'Fraud scorer', 'worker', 'worker.fargate');
      link(p, 'app', 'scans', 'async');
      for (const id of ['archive', 'fraud']) {
        link(p, 'scans', id, 'async');
        link(p, id, 'db', 'sync');
      }
      for (const e of p.edges.slice(-5)) Object.assign(e, { carries: 'writes' });
    });
    const work = (id: string) => doc.nodes.find((n) => n.id === id)!.config['cpuMsPerRequest'];
    expect([work('fraud'), work('archive')]).toEqual([40, 4]);
    expect(diffSummary).not.toContain('Not used');
  });

  it('a worker that only repeats what failed is no second kind of work', async () => {
    const text =
      'Parcels, 300 scans per second, 10% reads, 1 KB payload, 300 ms, $90,000 a month. Each scan is scored for fraud, which takes 40 ms per scan.';
    const { doc, diffSummary } = await drafted(text, (p) => {
      add(p, 'scans', 'Scans', 'queue', 'queue.sqs');
      add(p, 'processor', 'Processor', 'worker', 'worker.fargate');
      add(p, 'failed', 'Retries', 'queue', 'queue.sqs');
      add(p, 'replay', 'Replay', 'worker', 'worker.fargate');
      link(p, 'app', 'scans', 'async');
      link(p, 'scans', 'processor', 'async');
      link(p, 'processor', 'db', 'sync');
      link(p, 'processor', 'failed', 'async');
      link(p, 'failed', 'replay', 'async');
      link(p, 'replay', 'db', 'sync');
      for (const e of p.edges.slice(-6))
        Object.assign(e, { carries: 'writes', traffic: undefined });
      p.edges.at(-3)!.traffic = 'on_failure';
    });
    expect(doc.nodes.find((n) => n.id === 'processor')!.config['cpuMsPerRequest']).toBe(40);
    expect(diffSummary).not.toContain('Not used');
  });

  it('a system that is for sending alerts sends all of them, whatever the model says', async () => {
    const text =
      'PulseAlert sends emergency alerts for cities. 40 RPS, half of the requests are writes, 75% cache hit ratio, 1 KB payload, 500 ms, $90,000 a month. An outside text message provider accepts 300 requests per second. Every alert must be delivered.';
    const { result } = await drafted(text, (p) => {
      add(p, 'alerts', 'Alerts', 'queue', 'queue.sqs');
      add(p, 'dispatch', 'Dispatcher', 'worker', 'worker.fargate');
      add(p, 'sms', 'Text message provider', 'external', 'external.api');
      link(p, 'app', 'alerts', 'async');
      link(p, 'alerts', 'dispatch', 'async');
      link(p, 'dispatch', 'db', 'sync');
      link(p, 'dispatch', 'sms', 'sync');
      for (const e of p.edges.slice(-4))
        Object.assign(e, { carries: 'writes', traffic: undefined });
      p.edges.at(-1)!.traffic = 'some';
    });
    expect(result.regimes.baseline.nodes['sms']!.offered.writeRps).toBeCloseTo(20, 0);
  });

  it('what one record costs counts for every record of a file, also on the way to a warehouse', () => {
    const doc = seed('b5');
    doc.workload.batch = { ...doc.workload.batch!, recordsPerFile: 2000 };
    for (const e of doc.edges) delete e.callsPerRequest;
    const calls = (figures?: { itemWorkMs: number }) =>
      withFigures(
        { doc, inputOrigins: {} },
        figures && { outside: outsideCalls(''), ...figures },
        bundles.catalog,
      ).doc.edges.filter((e) => e.callsPerRequest === 2000).length;
    // Without a cost for a record, the loader only tells the warehouse to fetch the files.
    expect(calls()).toBe(0);
    expect(calls({ itemWorkMs: 8 })).toBeGreaterThan(0);
  });

  it('"most of them fetch a video" decides how the reads are divided', async () => {
    const drawn = (p: TopologyProposal) => {
      add(p, 'cdn', 'CDN', 'cdn', 'cdn.cloudfront');
      add(p, 'media', 'Videos', 'objectStorage', 'objectStorage.s3');
      link(p, 'client', 'cdn', 'sync');
      link(p, 'cdn', 'media', 'sync');
      for (const e of p.edges.slice(-2)) Object.assign(e, { carries: 'reads', traffic: undefined });
    };
    const base = 'Courses, 200 RPS, 75% cache hit ratio, 400 ms, $90,000 a month, 2 KB payload.';
    const files = async (more: string) => {
      const { doc, inputOrigins } = await drafted(`${base} ${more}`, drawn);
      const at = doc.edges.findIndex((e) => e.source === 'client' && e.target === 'cdn');
      return [doc.edges[at]!.share?.read, inputOrigins[`/edges/${at}/share/read`]];
    };
    expect(
      await files('95% of the requests are reads, and most of them fetch a video of 400 KB.'),
    ).toEqual([0.8, 'assumed']);
    expect(await files('95% of the requests are reads. Each video has 400 KB.')).toEqual([
      undefined,
      undefined,
    ]);
  });
});
