import { readFileSync, writeFileSync } from 'node:fs';
import {
  type ArchitectureDoc,
  type ClarificationAnswers,
  type LlmCallRequest,
  type LlmCallResult,
  type LlmPort,
  type ValidResult,
} from '@systemcraft/domain';
import { evaluate } from '@systemcraft/engine';
import { beforeAll, describe, expect, it } from 'vitest';
import { pipeline, questionOf } from './drafts.js';
import { bundles, draftHarness, draftJob, drive } from './helpers.js';

// The live drafts of 25 and 26 December 2026, replayed: the model's stored answers through today's code, with no model
// call. Each of these found a defect or proved a fix, so a change that moves one of them has to say why.
//
// The text of `card-payments-1` names the outside provider that the model had drawn for a text without one: the answer
// stays a test of what a slow provider does to a design (`payments.test.ts` has the text as it was).
//
// When a change is meant to move a result, look at the difference first, then write the new ones:
//   UPDATE_PAST_DRAFTS=1 pnpm exec vitest run --project @systemcraft/ai past-drafts
//   pnpm exec prettier --write ai/pipelines/test/past

const FILE = new URL('./past/drafts.json', import.meta.url);
interface Outcome {
  costUsd: number | null;
  latencyMs: number | string;
  worstLoad: number;
  missed: string[];
  /** Component, size, copies. */
  parts: string[];
  /** Where a connection does not simply carry everything: its share, size and items per file. */
  traffic: Record<string, string>;
}
interface Past {
  name: string;
  text: string;
  answers: ClarificationAnswers['items'];
  extract: unknown;
  topology: unknown[];
  expected: Outcome | null;
}
interface Replayed {
  doc: ArchitectureDoc;
  result: ValidResult;
  summary: string;
  outcome: Outcome;
}

const past = JSON.parse(readFileSync(FILE, 'utf8')) as Past[];
const round = (value: number, digits: number): number => Number(value.toFixed(digits));

function outcomeOf(doc: ArchitectureDoc, result: ValidResult): Outcome {
  const regime = result.regimes.peak ?? result.regimes.baseline;
  const loads = Object.values(regime.nodes).map((n) => (typeof n.rho === 'number' ? n.rho : 0));
  const { e2eMs } = regime.latency;
  return {
    costUsd: result.cost.status === 'AVAILABLE' ? round(result.cost.totalMicroUsd / 1e6, 2) : null,
    latencyMs: typeof e2eMs === 'number' ? round(e2eMs, 1) : e2eMs,
    worstLoad: round(Math.max(...loads), 3),
    missed: [
      ...new Set(result.verdict.checks.flatMap((c) => (c.status === 'FAIL' ? [c.check] : []))),
    ],
    parts: doc.nodes
      .map((n) => {
        const copies = n.policies?.autoscaling?.max ?? n.config['replicas'];
        return [n.variant, n.standsFor, n.tier, copies === undefined ? '' : `x${String(copies)}`]
          .filter(Boolean)
          .join(' ');
      })
      .sort(),
    traffic: Object.fromEntries(
      doc.edges.flatMap((e) => {
        const said = [
          e.share?.read === undefined ? '' : `reads ${round(e.share.read * 100, 3)}%`,
          e.share?.write === undefined ? '' : `writes ${round(e.share.write * 100, 3)}%`,
          e.payloadKB === undefined ? '' : `${e.payloadKB} KB`,
          e.itemsPerFile === undefined ? '' : `${e.itemsPerFile} per file`,
        ].filter(Boolean);
        return said.length > 0 ? [[`${e.source} > ${e.target}`, said.join(', ')]] : [];
      }),
    ),
  };
}

/** The stored answers in the order the model gave them; it has nothing to add after that. */
function storedModel({ extract, topology }: Past): LlmPort {
  let next = 0;
  return {
    call: <T>(request: LlmCallRequest<T>): Promise<LlmCallResult<T>> => {
      const meta = {
        origin: 'fixture' as const,
        cached: false,
        attempt: 1,
        usage: null,
        costMicroUsd: 0,
      };
      const answer =
        request.task === 'extract'
          ? extract
          : request.task === 'topology'
            ? topology[next++]
            : undefined;
      if (answer === undefined)
        return Promise.resolve({ status: 'refused', code: 'E_MODEL_REFUSED', ...meta });
      const parsed = request.schema.safeParse(structuredClone(answer));
      return Promise.resolve(
        parsed.success
          ? { status: 'ok', value: parsed.data, ...meta }
          : { status: 'invalid', code: 'E_SCHEMA_INVALID', ...meta },
      );
    },
  };
}

async function replay(draft: Past): Promise<Replayed> {
  let answers: ClarificationAnswers | undefined;
  for (let round = 1; round <= 4; round += 1) {
    const harness = draftHarness(storedModel(draft));
    const job = draftJob(draft.text, answers ? { answers } : {});
    const { outcome } = await drive(pipeline, job, harness.deps);
    const question = questionOf(outcome);
    if (!question) {
      const [proposal] = harness.proposals;
      if (!proposal) throw new Error(`${draft.name}: no proposal`);
      const { proposedVersionDoc: doc, diffSummary: summary } = proposal;
      const result = evaluate({ doc }, bundles);
      if (!result.valid) throw new Error(`${draft.name}: not valid`);
      return { doc, result, summary, outcome: outcomeOf(doc, result) };
    }
    answers = {
      clarificationId: question.clarificationId,
      sourceJobId: 'job_aaaaaaaaaaaaaaaa',
      textHash: question.textHash,
      items: draft.answers,
    };
  }
  throw new Error(`${draft.name}: still asking`);
}

const now = new Map<string, Replayed>();
beforeAll(async () => {
  for (const draft of past) now.set(draft.name, await replay(draft));
  if (process.env['UPDATE_PAST_DRAFTS'] === '1') {
    for (const draft of past) draft.expected = now.get(draft.name)?.outcome ?? null;
    writeFileSync(FILE, `${JSON.stringify(past, null, 2)}\n`);
  }
}, 110_000);
const of = (name: string): Replayed => {
  const found = now.get(name);
  if (!found) throw new Error(`no draft ${name}`);
  return found;
};

describe('the live drafts of 25 and 26 December 2026', () => {
  it.each(past.map((p) => p.name))('%s gives the same design, load, speed and cost', (name) => {
    expect(of(name).outcome).toEqual(past.find((p) => p.name === name)?.expected);
  });
});

describe('what was fixed because of them', () => {
  const rate = ({ doc, result }: Replayed, standsFor: string) =>
    doc.nodes
      .filter((n) => n.standsFor === standsFor)
      .map((n) => {
        const { readRps, writeRps } = result.regimes.baseline.nodes[n.id]!.offered;
        return round(readRps + writeRps, 1);
      });
  const lines = ({ result }: Replayed) =>
    result.cost.status === 'AVAILABLE' ? result.cost.lines : [];

  it('no peak is invented for a text that names none', () => {
    for (const name of ['ride-hailing-1', 'saas-1', 'flight-booking-1'])
      expect(of(name).doc.workload.peak).toBeUndefined();
  });

  it('a recovery queue gets only the work that failed', () => {
    expect(Object.values(of('ride-hailing-1').outcome.traffic)).toContain('writes 0.1%');
  });

  it('parts that only add speed are left out over the budget, and services scale with a peak', () => {
    expect(of('url-shortener-1').doc.nodes.some((n) => n.type === 'cdn')).toBe(false);
    expect(of('exam-results-1').doc.nodes.some((n) => n.policies?.autoscaling)).toBe(true);
  });

  it('A6 a firewall and a limit that only the model wanted do not cost the budget', () => {
    for (const name of ['url-shortener-2', 'url-shortener-5']) {
      const { doc, summary, outcome } = of(name);
      expect(doc.nodes.some((n) => n.type === 'waf')).toBe(false);
      expect(outcome.missed).toEqual([]);
      expect(summary).toContain('left out, because your text asks for none');
    }
    // Customers pay here, and the limit is a must-have.
    expect(of('flash-sale-1').doc.nodes.some((n) => n.type === 'waf')).toBe(true);
  });

  it('read replicas pay for their storage', () => {
    expect(lines(of('ride-hailing-1')).map((l) => l.item)).toContain('Read replica storage');
  });

  it('outside companies cost nothing themselves, and the data sent to them does', () => {
    const ads = of('ad-server-4');
    expect(rate(ads, 'third_party')).toEqual([500, 500, 500]);
    const outside = new Set(ads.doc.nodes.flatMap((n) => (n.standsFor ? [n.id] : [])));
    expect(lines(ads).filter((l) => l.nodeId !== null && outside.has(l.nodeId))).toEqual([]);
    const sent = lines(ads).filter((l) => /^Data sent out|^NAT/.test(l.item));
    expect(sent.reduce((sum, l) => sum + l.microUsd, 0) / 1e6).toBeCloseTo(5190.55, 0);
  });

  it('a design with fewer companies than the text names says so', () => {
    expect(of('ad-server-1').summary).toContain('“three outside bidders”');
    expect(of('ad-server-3').summary).not.toContain('“three outside bidders”');
  });

  it('a small slip in a cache does not cost the design that has all of them', () => {
    expect(rate(of('ad-server-3'), 'third_party')).toHaveLength(3);
  });

  it('log lines are collected into files', () => {
    expect(Object.values(of('ad-server-4').outcome.traffic)).toContain('100 per file');
  });

  it('every search asks every airline, a payment goes to one provider', () => {
    for (const name of ['flight-booking-1', 'flight-booking-2']) {
      expect(rate(of(name), 'third_party')).toEqual([183, 183, 183, 183, 183]);
      expect(rate(of(name), 'payment')).toEqual([1.5, 1.5]);
    }
  });

  it('a SaaS counts its usage once, in small records, on servers', () => {
    const saas = of('saas-3');
    expect(Object.values(saas.outcome.traffic)).toContain('1 KB');
    expect(saas.summary).toContain('on servers instead of functions');
    expect(saas.outcome.costUsd).toBeLessThan(7500);
  });

  it('speed that is out of reach is not bought, and what is slow is named', () => {
    const cards = of('card-payments-1');
    expect(cards.outcome.costUsd).toBeLessThan(1000);
    expect(cards.summary).toContain('More capacity does not reach the latency target of 150 ms');
  });

  it('an own figure of the text is used on the path it is about', () => {
    expect(Object.values(of('card-payments-1').outcome.traffic)).toContain('writes 2%');
  });

  it('a system that decides on payments itself has no provider', () => {
    const cards = of('card-payments-2');
    expect(rate(cards, 'payment')).toEqual([]);
    expect(cards.outcome.missed).toEqual([]);
  });

  it('files leave the CDN at the size the text gives them', () => {
    const images = of('image-gallery-1');
    expect(images.outcome.traffic['browser > cdn']).toBe('45 KB');
    const sent = lines(images).find((l) => l.item === 'Data transfer out');
    expect(sent!.microUsd / 1e6).toBeCloseTo(482.34, 1);
  });

  it('work is done by the deadline of the text, also at the peak', () => {
    const meters = of('smart-meters-1');
    expect(meters.doc.workload.asyncTargetSec).toBe(60);
    expect(meters.summary).not.toContain('Not used');
    expect(meters.result.regimes.peak!.queues['usage']!.maxAgeSec).toBe(0);
  });

  it('two readers of a stream are each large enough for themselves', () => {
    const { readers } = of('parcel-hub-1').result.regimes.baseline.queues['scans']!;
    for (const id of ['status', 'fraud'])
      expect(Number(readers![id]!.steadyUtilisation)).toBeLessThanOrEqual(0.95);
  });

  it('what is overloaded at every size gets the closest one, and the draft says so', () => {
    expect(of('e-commerce-1').summary).toMatch(
      /No available size is enough for .+The closest size/,
    );
  });
});
