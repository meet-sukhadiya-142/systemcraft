import {
  type ArchitectureDoc,
  type LlmCallRequest,
  type LlmCallResult,
  type LlmPort,
  type PipelineEvent,
  type TopologyProposal,
  topologyProposalSchema,
} from '@systemcraft/domain';
import { evaluate, validate } from '@systemcraft/engine';
import { describe, expect, it, vi } from 'vitest';
import { answersTo, drafted, FLASH, pipeline, questionOf, type Scenario, TEXT } from './drafts.js';
import { bundles, draftHarness, draftJob, drive, fixtureLlm } from './helpers.js';

// Whole designs are sized here, several a test: about a second each, and several times that on a busy CI machine.
vi.setConfig({ testTimeout: 60_000 });

const gates = (events: PipelineEvent[]) =>
  Object.fromEntries(
    events.flatMap((e) => (e.type === 'gate' ? [[e.data.gate, e.data] as const] : [])),
  );
/** Replaces the answer of one task. */
const answering =
  (task: string, answer: () => Promise<LlmCallResult<never>>) =>
  (port: LlmPort): LlmPort => ({
    call: <T>(request: LlmCallRequest<T>) =>
      request.task === task ? answer() : port.call(request),
  });
const status = (value: 'refused' | 'invalid' | 'blocked' | 'error', code: string) => async () => ({
  origin: 'fixture' as const,
  cached: false,
  attempt: 1,
  usage: null,
  costMicroUsd: 0,
  status: value,
  code,
});

describe('AIA-07 draft pipeline', () => {
  it('B.3 asks for the provider limits first, and proposes nothing until it has them', async () => {
    const { llm } = fixtureLlm('flash-sale');
    const harness = draftHarness(llm);
    const { outcome } = await drive(pipeline, draftJob(FLASH), harness.deps);
    expect(questionOf(outcome)).toMatchObject({
      clarificationId: 'clr_aaaaaaaaaaaaaaaa',
      items: [{ itemId: 'missing_required:rateLimitRps:payments.checkout' }],
    });
    expect([harness.proposals, harness.reports]).toEqual([[], []]);
  });

  describe('A8 what a design will need is asked for before it is paid for', () => {
    const asked = async (scenario: Scenario, text: string = TEXT[scenario]) => {
      const { llm, requests } = fixtureLlm(scenario);
      const harness = draftHarness(llm);
      const { outcome } = await drive(pipeline, draftJob(text), harness.deps);
      return {
        items: questionOf(outcome)?.items.map((i) => i.itemId) ?? [],
        tasks: requests.map((r) => r.task),
      };
    };

    it('the limit of a provider that the requirement needs', async () => {
      const { items, tasks } = await asked('flash-sale');
      expect(items).toEqual(['missing_required:rateLimitRps:payments.checkout']);
      expect(tasks).toEqual(['extract']);
    });

    it('all of them at once, with whatever else is missing', async () => {
      const { items, tasks } = await asked('b4-booking');
      expect(items).toEqual(
        expect.arrayContaining([
          'missing_required:rps',
          'missing_required:rateLimitRps:payments.checkout',
        ]),
      );
      // The third party may be the payment provider, so its limit is not asked for before a design has one.
      expect(items).not.toContain('missing_required:rateLimitRps:integration.third_party');
      expect(tasks).toEqual(['extract']);
      const named = `${TEXT['b4-booking']}. It asks two outside hotel suppliers for rooms`;
      expect((await asked('b4-booking', named)).items).toEqual(
        expect.arrayContaining(['missing_required:rateLimitRps:integration.third_party']),
      );
    });

    it('how many records a file has, when the load comes in files', async () => {
      const load = `${TEXT.i1}. Every night 40 million records arrive in files and must be loaded within 3 hours`;
      expect((await asked('i1', load)).items).toEqual(['missing_required:recordsPerFile']);
      expect((await asked('i1', load.replace('in files', 'in one stream'))).items).toEqual([]);
      const said = load.replace('in files', 'in files of 2,000 records');
      expect((await asked('i1', said)).items).toEqual([]);
    });

    it('nothing is asked twice, and nothing the design does not need is asked at all', async () => {
      const { round, requests } = await drafted('flash-sale');
      expect(round).toBe(2);
      expect(requests.filter((r) => r.task === 'topology')).toHaveLength(1);
      expect((await asked('i1')).items).toEqual([]);
    });
  });

  it('B.3 lands an INFEASIBLE as-built proposal without the gateway that limited it', async () => {
    const { outcome, events, proposals, reports } = await drafted('flash-sale');
    expect(outcome.status).toBe('succeeded');
    expect(proposals).toHaveLength(1);
    const result = evaluate({ doc: proposals[0]!.proposedVersionDoc }, bundles);
    if (!result.valid) throw new Error('invalid');
    expect(result.verdict.overall).toBe('INFEASIBLE');
    const { G3, G4 } = gates(events);
    expect(G3).toMatchObject({ status: 'warn' });
    // The gateway cannot carry the peak and nothing asks for it, so code leaves it out (AIA-11). The budget stays missed.
    expect(proposals[0]!.diffSummary).toContain('API Gateway replaced by a load balancer');
    expect(G3?.details.map((d) => d.message)).toEqual(['budget misses its target']);
    // Retries, breakers and idempotency come from the MUST rules, whatever the model cited.
    expect(G4).toMatchObject({ status: 'pass' });
    const text = reports[0]!.narrative.segments;
    expect(text[0]).toEqual({ kind: 'text', text: 'This draft does not meet every target.' });
    // Every figure is a metric with links, never text.
    expect(text.flatMap((s) => (s.kind === 'text' ? [s.text] : [])).join('')).not.toMatch(/\d/);
  });

  it('AIA-12 · the explanation answers first, then lists the figures, each of them once', async () => {
    const { reports } = await drafted('b4-booking', (port) => ({
      call: async (request) => {
        const answer = await port.call(request);
        if (request.task !== 'draft_explain' || answer.status !== 'ok') return answer;
        // A model that picks every figure it is offered, the same latency under two names among them.
        const data = request.messages[1]!.content;
        const claimIds = [...new Set(data.match(/"c\d+"/g) ?? [])].map((id) => id.slice(1, -1));
        return { ...answer, value: { ...(answer.value as object), claimIds } as never };
      },
    }));
    const { segments } = reports[0]!.narrative;
    const text = segments
      .map((s) => (s.kind === 'text' ? s.text : s.kind === 'metric' ? s.display : ''))
      .join('');
    const [lead, figures] = text.split('\n\n');
    expect(lead).toMatch(/^This draft /);
    expect(lead).not.toContain('•');
    expect(figures).toMatch(/^What the numbers show:\n• /);
    expect(text).toMatch(/\n\n(Why|Worth considering):\n• /);
    const items = figures!.split('\n• ').slice(1);
    expect(items.length).toBeGreaterThan(2);
    expect(new Set(items).size).toBe(items.length);
  }, 60_000);

  it.each(Object.keys(TEXT) as Scenario[])(
    'T-10 · %s ends as one valid, repeatable proposal with its origins and policy',
    async (scenario) => {
      const { outcome, proposals, requests } = await drafted(scenario);
      expect(outcome).toMatchObject({ status: 'succeeded', result: { type: 'report' } });
      // The booking design's first payment path breaks TR-04, so it is the one that needs a repair.
      expect(requests.map((r) => `${r.task}${r.repair ? ' repair' : ''}`)).toEqual([
        'extract',
        'topology',
        ...(scenario === 'b4-booking' ? ['topology repair'] : []),
        'draft_explain',
      ]);
      expect(proposals).toHaveLength(1);
      const [proposal] = proposals;
      const errors = validate({ doc: proposal!.proposedVersionDoc }, bundles).filter(
        (i) => i.severity === 'error',
      );
      expect(errors).toEqual([]);
      expect(proposal).toMatchObject({ versionOrigin: 'ai_draft', policy: { source: 'proposed' } });
      expect(proposal?.proposedRequirement?.traits.length).toBeGreaterThan(0);
      expect(proposal?.inputOrigins['/constraints/monthlyBudgetUsd']).toBe('draft');
      expect(proposal?.inputOrigins['/workload/payloadKB']).toBe('profile_default');
      expect((await drafted(scenario)).proposals).toEqual(proposals);
    },
    // Two full sizings of up to half a second each, on a machine that may be busy.
    60_000,
  );

  it('AIA-10 · side paths get an assumed share, whatever the model says, and it reaches the engine', async () => {
    const { proposals } = await drafted('b4-booking');
    const { proposedVersionDoc: doc, inputOrigins } = proposals[0]!;
    const shares = doc.edges.flatMap((e, i) =>
      Object.entries(e.share ?? {}).map(([cls, value]) => ({
        to: doc.nodes.find((n) => n.id === e.target)?.variant,
        cls,
        value,
        origin: inputOrigins[`/edges/${i}/share/${cls}`],
      })),
    );
    expect(shares).toContainEqual({
      to: 'search.opensearch',
      cls: 'read',
      value: 0.3,
      origin: 'assumed',
    });
    expect(shares.every((s) => s.origin === 'assumed')).toBe(true);
    const result = evaluate({ doc }, bundles);
    if (!result.valid) throw new Error('invalid');
    const writes = doc.workload.rps * (1 - doc.workload.readShare);
    const pay = doc.nodes.find((n) => n.standsFor === 'payment')!;
    expect(result.regimes.baseline.nodes[pay.id]?.offered.writeRps).toBeCloseTo(writes * 0.05);
  });

  it('D-47 · the explanation is written about what a component stands for', async () => {
    const { requests } = await drafted('b4-booking');
    const asked = requests.filter((r) => r.task === 'draft_explain').at(-1)!;
    const text = asked.messages.map((m) => m.content).join('');
    for (const name of ['scheduler.eventbridge', 'external.payment', 'email.ses'])
      expect(text).toContain(`"variant":"${name}"`);
  });

  it('AIA-10 · every write of a flash sale stays an order', async () => {
    const { proposals } = await drafted('flash-sale');
    expect(proposals[0]?.proposedVersionDoc.edges.some((e) => e.share)).toBe(false);
  });

  /** The flash sale whose payment queue is filled by a schedule instead of the checkout, as a live answer once did. */
  const unpaid = (port: LlmPort, repaired: boolean): LlmPort => {
    let first: unknown;
    return {
      call: <T>(request: LlmCallRequest<T>) => {
        if (request.task !== 'topology') return port.call(request);
        const broken = !request.repair || !repaired;
        const schema = {
          safeParse: (value: unknown) => {
            const answer = structuredClone(value) as TopologyProposal;
            if (broken) {
              const [client] = answer.nodes;
              answer.nodes.push(
                { ...client!, id: 'cron', type: 'scheduler', variant: 'scheduler.eventbridge' },
                { ...client!, id: 'jobs', type: 'worker', variant: 'worker.lambda' },
              );
              for (const edge of answer.edges) {
                if (edge.target === 'orderq') edge.source = 'jobs';
              }
              answer.edges.push({
                source: 'cron',
                target: 'jobs',
                mode: 'async',
                carries: 'writes',
                purpose: 'Runs jobs.',
              });
            }
            return request.schema.safeParse(answer);
          },
        };
        // The fixture has one answer; a repair gets the same one, broken again or not.
        if (request.repair && first) {
          const parsed = schema.safeParse(first);
          if (parsed.success) {
            return Promise.resolve({
              origin: 'fixture' as const,
              cached: false,
              attempt: 2,
              usage: null,
              costMicroUsd: 0,
              status: 'ok' as const,
              value: parsed.data,
            });
          }
        }
        return port.call({
          ...request,
          schema: {
            safeParse: (value) => {
              first = value;
              return schema.safeParse(value);
            },
          },
        });
      },
    };
  };
  const repairsOf = (requests: LlmCallRequest<unknown>[]) =>
    requests.filter((r) => r.task === 'topology').length;

  it('a payment no customer reaches goes back to the model, and the repaired design is used', async () => {
    const sent: LlmCallRequest<unknown>[] = [];
    const { outcome, events, proposals, reports } = await drafted('flash-sale', (port) => {
      const inner = unpaid(port, true);
      return { call: (request) => (sent.push(request), inner.call(request)) };
    });
    expect(outcome.status).toBe('succeeded');
    const repair = sent.find((r) => r.task === 'topology' && r.repair);
    expect(repair?.messages[1]?.content).toContain('no customer request leads to pay, only cron');
    expect(gates(events)['G1']?.status).toBe('repaired');
    expect(gates(events)['G4']?.status).toBe('pass');
    expect(proposals[0]?.proposedVersionDoc.nodes.some((n) => n.id === 'cron')).toBe(false);
    expect(JSON.stringify(reports[0]?.narrative)).not.toContain('Almost no customer traffic');
  });

  it('a gap that stays keeps the valid design, says so, and is not paid for a third time', async () => {
    const sent: LlmCallRequest<unknown>[] = [];
    const { outcome, events, proposals, reports } = await drafted('flash-sale', (port) => {
      sent.length = 0;
      const inner = unpaid(port, false);
      return { call: (request) => (sent.push(request), inner.call(request)) };
    });
    expect(outcome.status).toBe('succeeded');
    expect(proposals).toHaveLength(1);
    expect(repairsOf(sent)).toBe(2);
    expect(gates(events)['G4']?.details.map((d) => d.code)).toContain('payments.checkout');
    expect(gates(events)['G3']?.details.map((d) => d.code)).toContain('low_traffic');
    const text = reports[0]!.narrative.segments
      .flatMap((s) => (s.kind === 'text' ? [s.text] : []))
      .join('');
    expect(text).toMatch(/Almost no customer traffic reaches .*, so the real load and cost may be/);
  });

  it('a repair that is cut off does not cost the valid design it was to improve', async () => {
    const { outcome, proposals } = await drafted('flash-sale', (port) => {
      const inner = unpaid(port, false);
      return {
        call: (request) =>
          request.task === 'topology' && request.repair
            ? status('error', 'E_GATEWAY_UNAVAILABLE')()
            : inner.call(request),
      };
    });
    expect(outcome.status).toBe('succeeded');
    expect(proposals).toHaveLength(1);
  });

  describe('a system that decides on payments itself', () => {
    const OWN = `Banks send transactions and we approve or decline each one. ${TEXT.i1}, 2 KB payload, 200 ms latency`;
    /** The web app fixture; the first answer, and the second too when `stubborn`, calls a payment provider. */
    const decided = async (stubborn: boolean, text = OWN) => {
      const { llm, requests } = fixtureLlm('i1');
      const harness = draftHarness({
        call: <T>(request: LlmCallRequest<T>) =>
          llm.call({
            ...request,
            schema: {
              safeParse: (value: unknown) => {
                if (request.task !== 'topology' || (request.repair && !stubborn))
                  return request.schema.safeParse(value);
                const p = topologyProposalSchema.parse(structuredClone(value));
                const app = p.nodes.find((n) => n.id === 'app')!;
                const own = {
                  type: 'external',
                  variant: 'external.payment',
                  label: 'Card network',
                };
                p.nodes.push({ ...app, ...own, id: 'pay', qualitative: {} });
                p.edges.push({
                  source: 'app',
                  target: 'pay',
                  mode: 'sync',
                  carries: 'writes',
                  purpose: 'Charge',
                });
                return request.schema.safeParse(p);
              },
            },
          }),
      });
      const { outcome } = await drive(pipeline, draftJob(text), harness.deps);
      const designs = requests.filter((r) => r.task === 'topology');
      return { outcome, designs, proposals: harness.proposals };
    };

    it('an invented provider goes back once, before the user is asked for its limit', async () => {
      const { outcome, designs, proposals } = await decided(false);
      expect(questionOf(outcome)).toBeNull();
      expect(designs).toHaveLength(2);
      expect(designs[0]!.messages[1]!.content).toContain('decides on the payments itself');
      expect(designs[1]!.messages[1]!.content).toContain('"code":"invented_provider"');
      expect(proposals[0]!.proposedVersionDoc.nodes.some((n) => n.standsFor)).toBe(false);
      expect(proposals[0]!.diffSummary).not.toContain('outside one');
    });

    it('one that is drawn again is asked about as before: the draft is not lost', async () => {
      const { outcome, designs, proposals } = await decided(true);
      expect(designs).toHaveLength(2);
      expect(questionOf(outcome)?.items.map((i) => i.field)).toEqual(['rateLimitRps']);
      expect(proposals).toEqual([]);
    });

    it('a text that names a provider keeps it, with no extra call', async () => {
      const text = OWN.replace('each one.', 'each one through a payment provider.');
      const { outcome, designs } = await decided(true, text);
      expect(designs).toHaveLength(1);
      expect(questionOf(outcome)?.items.map((i) => i.field)).toEqual(['rateLimitRps']);
    });
  });

  it('a latency target out of reach names what takes the time, and one that is met says nothing', async () => {
    const draft = async (latency: string) => {
      const harness = draftHarness(fixtureLlm('i1').llm);
      const text = `${TEXT.i1}, ${latency} latency`;
      await drive(pipeline, draftJob(text), harness.deps);
      return harness.proposals[0]!;
    };
    const missed = await draft('5 ms');
    expect(missed.diffSummary).toMatch(
      /More capacity does not reach the latency target of 5 ms: .+ alone takes \d+ of \d+ ms, so the design itself has to change\./,
    );
    expect((await draft('200 ms')).diffSummary).not.toContain('More capacity');
  });

  it('the draft says what the text left out, and which of its figures it could not use', async () => {
    const { proposals } = await drafted('i1');
    expect(proposals[0]!.diffSummary).toMatch(
      /Your text does not say these, so they are assumed: 2 KB a request, a 200 ms latency target\.$/,
    );
    const harness = draftHarness(fixtureLlm('i1').llm);
    const text = `${TEXT.i1}, 2 KB payload, 200 ms latency, 99.9% availability. 5% of parcels are returned`;
    await drive(pipeline, draftJob(text), harness.deps);
    expect(harness.proposals[0]!.diffSummary).toMatch(
      /Not used from your text: “99\.9%”, “5% of parcels are returned”\.$/,
    );
    expect(harness.proposals[0]!.diffSummary).not.toContain('assumed');
  });

  it('no repair is started that the attempt has no time for', async () => {
    const { llm, requests } = fixtureLlm('b4-booking');
    const harness = draftHarness(llm);
    const soon = new Date(Date.now() + 10_000).toISOString();
    // The traffic first, then the limits of the providers it drew.
    const first = answersTo(
      (await drive(pipeline, draftJob(TEXT['b4-booking']), harness.deps)).outcome,
    );
    harness.deps.llm = fixtureLlm('b4-booking').llm;
    const second = answersTo(
      (await drive(pipeline, draftJob(TEXT['b4-booking'], { answers: first }), harness.deps))
        .outcome,
    );
    harness.deps.llm = fixtureLlm('b4-booking').llm;
    const job = draftJob(TEXT['b4-booking'], {
      answers: { ...second, items: [...first.items, ...second.items] },
      attemptDeadline: soon,
    });
    harness.deps.llm = fixtureLlm('b4-booking').llm;
    const { outcome, events } = await drive(pipeline, job, harness.deps);
    expect(outcome.status).toBe('succeeded');
    expect(gates(events)['G4']?.status).toBe('warn');
    expect(requests.some((r) => r.repair)).toBe(false);
    expect(harness.proposals).toHaveLength(1);
  });

  it('what the model says a connection is for becomes a visible share, and never a figure of its own', async () => {
    const hooks = (doc: { edges: readonly { id: string; share?: unknown }[] }) =>
      doc.edges.findIndex((e) => e.id === 'app__hookq');
    const naming =
      (traffic: 'some' | 'on_failure') =>
      (port: LlmPort): LlmPort => ({
        call: <T>(request: LlmCallRequest<T>) =>
          port.call({
            ...request,
            schema: {
              safeParse: (value: unknown) => {
                const answer = structuredClone(value) as Partial<TopologyProposal>;
                const edge = answer.edges?.find((e) => e.source === 'app' && e.target === 'hookq');
                if (edge) edge.traffic = traffic;
                return request.schema.safeParse(answer);
              },
            },
          }),
      });
    const plain = (await drafted('b6-saas')).proposals[0]!;
    expect(plain.proposedVersionDoc.edges[hooks(plain.proposedVersionDoc)]?.share).toBeUndefined();
    for (const [use, write] of [
      ['some', 0.05],
      ['on_failure', 0.001],
    ] as const) {
      const [p] = (await drafted('b6-saas', naming(use))).proposals;
      const at = hooks(p!.proposedVersionDoc);
      expect(p!.proposedVersionDoc.edges[at]?.share).toEqual({ write });
      expect(p!.inputOrigins[`/edges/${at}/share/write`]).toBe('assumed');
    }
  });

  describe('a design that is badly overloaded', () => {
    /** Twice what the gateway may carry; the budget is out of the way. */
    const BUSY = 'Web app at 20,000 RPS, 80% reads, 75% cache hit ratio, $1,500,000 a month';
    /** Drafts it with the second answer changed, and counts the calls for a design. */
    const busy = async (change: (p: TopologyProposal) => void, text = BUSY) => {
      const { llm, requests } = fixtureLlm('i1');
      const harness = draftHarness({
        call: <T>(request: LlmCallRequest<T>) =>
          llm.call({
            ...request,
            schema: {
              safeParse: (value: unknown) => {
                if (request.task !== 'topology' || !request.repair)
                  return request.schema.safeParse(value);
                const answer = topologyProposalSchema.parse(structuredClone(value));
                change(answer);
                return request.schema.safeParse(answer);
              },
            },
          }),
      });
      const { outcome, events } = await drive(pipeline, draftJob(text), harness.deps);
      expect(outcome.status).toBe('succeeded');
      expect(harness.proposals).toHaveLength(1);
      const designs = requests.filter((r) => r.task === 'topology');
      return { doc: harness.proposals[0]!.proposedVersionDoc, designs, events };
    };
    const leaveOut = (id: string, from: string, to: string) => (p: TopologyProposal) => {
      p.nodes = p.nodes.filter((n) => n.id !== id);
      p.edges = p.edges.filter((e) => e.source !== id && e.target !== id);
      p.edges.push({ source: from, target: to, mode: 'sync', carries: 'both', purpose: 'Calls' });
    };
    const has = (doc: ArchitectureDoc, id: string) => doc.nodes.some((n) => n.id === id);

    it('goes back to the model once, which is told where and what feeds it, never by how much', async () => {
      const { doc, designs, events } = await busy(leaveOut('gw', 'client', 'lb'));
      expect(designs).toHaveLength(2);
      const asked = designs[1]!.messages[1]!.content;
      const data = JSON.parse(asked.slice(asked.indexOf('{'), asked.lastIndexOf('}') + 1));
      expect(data.repair).toEqual([
        expect.objectContaining({ code: 'overload', node: 'gw', allowed: expect.any(String) }),
      ]);
      expect(data.repair[0].allowed).toContain('client');
      expect(data.repair[0].allowed).not.toMatch(/\d/);
      expect(has(doc, 'gw')).toBe(false);
      expect(gates(events)['G1']?.status).toBe('repaired');
    });

    it('keeps the first design when the second is no better, and does not ask a third time', async () => {
      const same = await busy(() => undefined);
      expect(same.designs).toHaveLength(2);
      expect(has(same.doc, 'gw')).toBe(true);
      // Without its cache the database is far more overloaded, so this answer is not used.
      const worse = await busy((p) => {
        p.nodes = p.nodes.filter((n) => n.id !== 'cache');
        p.edges = p.edges.filter((e) => e.source !== 'cache' && e.target !== 'cache');
        p.edges.find((e) => e.source === 'app' && e.target === 'db')!.carries = 'both';
      });
      expect(worse.designs).toHaveLength(2);
      expect(has(worse.doc, 'cache')).toBe(true);
    });

    it('a small overload is not worth another call: sizes and savings deal with it', async () => {
      const text = 'Web app at 11,000 RPS, 80% reads, 75% cache hit ratio, $1,500,000 a month';
      expect((await busy(() => undefined, text)).designs).toHaveLength(1);
    });
  });

  describe('a design with fewer outside companies than the requirement names', () => {
    const PRICES =
      'Price site that asks three outside suppliers for a price. 200 RPS, 80% reads, 75% cache hit ratio, $15,000 a month. Each provider is limited to 5,000 RPS';
    /** The web app fixture, with `first` and then `second` suppliers that every request asks. */
    const priced = async (first: number, second: number, text = PRICES) => {
      const { llm, requests } = fixtureLlm('i1');
      const harness = draftHarness({
        call: <T>(request: LlmCallRequest<T>) =>
          llm.call({
            ...request,
            schema: {
              safeParse: (value: unknown) => {
                if (request.task !== 'topology') return request.schema.safeParse(value);
                const p = topologyProposalSchema.parse(structuredClone(value));
                const app = p.nodes.find((n) => n.id === 'app')!;
                for (let i = 1; i <= (request.repair ? second : first); i += 1) {
                  p.nodes.push({
                    ...app,
                    id: `supplier-${i}`,
                    type: 'external',
                    variant: 'external.api',
                    label: `Supplier ${i}`,
                    qualitative: {},
                  });
                  p.edges.push({
                    source: 'app',
                    target: `supplier-${i}`,
                    mode: 'sync',
                    carries: 'both',
                    purpose: 'Asks',
                    traffic: 'every_request',
                  });
                }
                return request.schema.safeParse(p);
              },
            },
          }),
      });
      const { outcome, events } = await drive(pipeline, draftJob(text), harness.deps);
      expect(outcome.status).toBe('succeeded');
      const { proposedVersionDoc: doc, diffSummary } = harness.proposals[0]!;
      const designs = requests.filter((r) => r.task === 'topology');
      const drawn = doc.nodes.filter((n) => n.standsFor === 'third_party');
      const result = evaluate({ doc }, bundles);
      if (!result.valid) throw new Error('invalid');
      const calls = drawn.map((n) => {
        const { readRps, writeRps } = result.regimes.baseline.nodes[n.id]!.offered;
        return Math.round(readRps + writeRps);
      });
      return { designs, calls, diffSummary, G4: gates(events)['G4'] };
    };

    it('goes back to the model once, and every company gets every request', async () => {
      const { designs, calls, diffSummary, G4 } = await priced(2, 3);
      expect(designs).toHaveLength(2);
      const asked = designs[1]!.messages[1]!.content;
      const data = JSON.parse(asked.slice(asked.indexOf('{'), asked.lastIndexOf('}') + 1));
      // The summary leaves every quantity out, so the first call needs the user's words as well.
      expect(designs[0]!.messages[1]!.content).toContain('three outside suppliers');
      expect(data.repair).toEqual([
        expect.objectContaining({
          code: 'missing_company',
          allowed: expect.stringContaining('“three outside suppliers”'),
        }),
      ]);
      expect(calls).toEqual([200, 200, 200]);
      expect(diffSummary).not.toContain('too low');
      expect(G4?.details.map((d) => d.code)).not.toContain('missing_company');
    });

    it('says so when the second answer is still short, and does not ask a third time', async () => {
      const { designs, calls, diffSummary, G4 } = await priced(2, 2);
      expect(designs).toHaveLength(2);
      expect(calls).toEqual([200, 200]);
      const note =
        'The requirement says “three outside suppliers”, but the design has 2, so its load and cost are too low.';
      expect(diffSummary).toContain(`. ${note}`);
      expect(G4).toMatchObject({ status: 'warn' });
      expect(G4?.details).toContainEqual({ code: 'missing_company', message: note });
    });

    it('costs no extra call when all are drawn, or when the requirement gives no number', async () => {
      expect((await priced(3, 3)).designs).toHaveLength(1);
      const open = PRICES.replace('three outside suppliers', 'outside suppliers');
      expect((await priced(1, 1, open)).designs).toHaveLength(1);
    });
  });

  it('a load no size carries gets the closest size, and the draft says which part it is', async () => {
    const { llm } = fixtureLlm('i1');
    const harness = draftHarness(llm);
    const text = 'Web app at 20,000 RPS, 80% reads, 75% cache hit ratio, $1,500,000 a month';
    const { outcome } = await drive(pipeline, draftJob(text), harness.deps);
    expect(outcome.status).toBe('succeeded');
    const { proposedVersionDoc: doc, diffSummary } = harness.proposals[0]!;
    const db = doc.nodes.find((n) => n.variant === 'rdbms.postgres')!;
    expect(db.tier).toBe('sql.large');
    const result = evaluate({ doc }, bundles);
    if (!result.valid) throw new Error('invalid');
    const rho = Number(result.regimes.baseline.nodes[db.id]?.rho);
    expect(rho).toBeGreaterThan(0.95);
    expect(diffSummary).toContain('connections. No available size is enough for ');
    expect(diffSummary).toContain(`${db.label} (${Math.round(rho * 100)}% of its capacity)`);
    expect(diffSummary).toContain('; the limit is 95%.');
    // A draft whose sizes are enough says nothing of the kind.
    expect((await drafted('i1')).proposals[0]!.diffSummary).not.toContain('No available size');
  });

  it('two budgets are a question, and no design is composed from them', async () => {
    const { llm, requests } = fixtureLlm('i1');
    const harness = draftHarness(llm);
    const text = 'Web app at 1,000 RPS, budget $1,500 a month, budget $2,500 a month';
    const { outcome } = await drive(pipeline, draftJob(text), harness.deps);
    expect(questionOf(outcome)?.items.map((i) => i.itemId)).toContain('conflict:budgetUsd');
    expect(harness.proposals).toEqual([]);
    expect(requests.map((r) => r.task)).toEqual(['extract']);
  });

  it.each([
    ['refused', status('refused', 'E_REFUSED')],
    ['invalid', status('invalid', 'E_SCHEMA_INVALID')],
    ['failing', status('error', 'E_GATEWAY_UNAVAILABLE')],
    ['throwing', () => Promise.reject(new Error('lost'))],
  ])('AIA-FR-14 a %s explanation leaves exactly one applicable proposal', async (_name, answer) => {
    const { outcome, events, proposals, reports } = await drafted(
      'i1',
      answering('draft_explain', answer),
    );
    expect(outcome).toMatchObject({ status: 'degraded', result: { type: 'report' } });
    expect(proposals).toHaveLength(1);
    expect(events.filter((e) => e.type === 'partial_result').map((e) => e.data)).toMatchObject([
      { kind: 'proposal' },
      { kind: 'claims' },
    ]);
    // The verdict is code's, so it is still there.
    const shown = JSON.stringify(reports[0]?.narrative.segments);
    expect(shown).toContain('This draft meets every target the engine checks.');
    expect(shown).toContain('AI explanation unavailable');
  });

  it('a slow explanation is given up when the job must wrap up', async () => {
    const { llm } = fixtureLlm('i1');
    const listeners = new Set<() => void>();
    const signal = {
      aborted: false,
      addEventListener: (_: 'abort', fn: () => void) => void listeners.add(fn),
      removeEventListener: (_: 'abort', fn: () => void) => void listeners.delete(fn),
    };
    const never = answering('draft_explain', () => {
      setTimeout(() => listeners.forEach((fn) => fn()), 5);
      return new Promise(() => {});
    });
    const harness = draftHarness(never(llm));
    const { outcome } = await drive(pipeline, draftJob(TEXT.i1, { signal }), harness.deps);
    expect(outcome.status).toBe('degraded');
    expect(harness.proposals).toHaveLength(1);
  });

  it('repairs are shared by the stages: one for the extraction leaves one for the graph', async () => {
    const { llm, requests } = fixtureLlm('edge-repair');
    const harness = draftHarness(answering('draft_explain', status('refused', 'E_REFUSED'))(llm));
    const text =
      'Booking site with payments at 300 RPS for $900 a month. The payment provider is limited to 500 RPS';
    await drive(pipeline, draftJob(text), harness.deps);
    expect(requests.map((r) => `${r.task}${r.repair ? ' repair' : ''}`)).toEqual([
      'extract',
      'extract repair',
      'topology',
      'topology repair',
    ]);
    expect(harness.proposals).toHaveLength(1);
  });

  it('a label that is too long is trimmed instead of costing the design', async () => {
    const long = `${'Payment and booking service '.repeat(3)}end`;
    const { outcome, proposals, requests } = await drafted('i1', (port) => ({
      call: (request) =>
        port.call({
          ...request,
          schema: {
            safeParse: (value) => {
              const answer = structuredClone(value) as { nodes?: { label: string }[] };
              if (answer.nodes?.[0]) answer.nodes[0].label = long;
              return request.schema.safeParse(answer);
            },
          },
        }),
    }));
    expect(outcome.status).toBe('succeeded');
    expect(requests).toHaveLength(3);
    expect(proposals[0]?.proposedVersionDoc.nodes[0]?.label).toBe(long.slice(0, 60).trim());
  });

  it('a repair of a malformed answer says where it was wrong, not what it said', async () => {
    const { llm, requests } = fixtureLlm('edge-repair');
    const harness = draftHarness(answering('draft_explain', status('refused', 'E_REFUSED'))(llm));
    const text =
      'Booking site with payments at 300 RPS for $900 a month. The payment provider is limited to 500 RPS';
    await drive(pipeline, draftJob(text), harness.deps);
    expect(requests[1]?.messages[1]?.content).toContain('"field":"/domain"');
  });

  it('a blocked call ends the job blocked, with a reason and no proposal', async () => {
    const { llm } = fixtureLlm('i1');
    const harness = draftHarness(answering('topology', status('blocked', 'E_BUDGET'))(llm));
    const { outcome } = await drive(pipeline, draftJob(TEXT.i1), harness.deps);
    expect(outcome).toMatchObject({ status: 'blocked', error: { code: 'E_BUDGET' } });
    expect(harness.proposals).toEqual([]);
  });

  it('every component the model may pick comes with evidence to cite', async () => {
    const { requests } = await drafted('i1');
    const topology = requests.find((r) => r.task === 'topology')!;
    const data: {
      components: { variant: string; type: string }[];
      facts: { id: string; variants: string | string[] }[];
    } = JSON.parse(topology.messages[1]!.content.slice('<data>\n'.length, -'\n</data>'.length));
    for (const type of ['client', 'loadBalancer', 'worker', 'queue', 'rdbms', 'external']) {
      const variants = data.components.filter((c) => c.type === type).map((c) => c.variant);
      expect(variants.length).toBeGreaterThan(0);
    }
    expect(data.facts.map((f) => f.id)).toEqual(
      expect.arrayContaining(['alb-layer7-routing', 'worker-visibility-timeout', 'sqs-decouple']),
    );
  });
});
