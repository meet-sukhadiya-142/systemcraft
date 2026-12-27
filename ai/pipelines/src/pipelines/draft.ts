import {
  type ArchitectureDoc,
  type ClarificationAnswers,
  type G0Report,
  type GroundingContext,
  type InputOrigins,
  isOutside,
  type Issue,
  type JobContext,
  type JobOutcome,
  type Pipeline,
  type PipelineDeps,
  type PipelineEvent,
  type PolicyContext,
  type ProposalRecord,
  type RenderedAnswer,
  type RequirementSpec,
  requirementSpecSchema,
  type RunRef,
  type SizingResult,
  movedOrigins,
  toPointer,
  type TopologyProposal,
  type ValidResult,
} from '@systemcraft/domain';
import { deriveTraits, knowledgeSubset, proposedPolicy } from '@systemcraft/knowledge';
import {
  allowList,
  checklist,
  coverage,
  crossCheckExtraction,
  decidesPayments,
  missingCompanies,
  namedCompanies,
  asksForAdmission,
  asksForFirewall,
  asksForGatewayFeatures,
  filesOpened,
  wordsNear,
  messagesAreTheWork,
  peopleShares,
  type OutsideCalls,
  outsideCalls,
  parseQuantities,
  type StatedShare,
  statedShares,
} from '@systemcraft/quality';
import { bindFacts } from '../claims/bindings.js';
import { claimCatalog } from '../claims/catalog.js';
import { EXPLANATION_UNAVAILABLE, renderVerdict } from '../claims/decision.js';
import { issueClaims } from '../claims/issue.js';
import { layOut, sections } from '../claims/layout.js';
import { renderAnswer, type RenderInput, unstated } from '../claims/render.js';
import { draftExplainData } from '../context/explain.js';
import { extractData } from '../context/extract.js';
import { withComponentFacts } from '../context/topology.js';
import type { PromptLibrary } from '../prompts.js';
import {
  assignCalls,
  type Figures,
  loadEnters,
  notWaitedFor,
  waitedInVain,
  outsideWords,
  unusedFigures,
} from '../proposal/figures.js';
import { draftInputs } from '../proposal/inputs.js';
import { neededLimits, type RequiredInput } from '../proposal/map.js';
import { nameOf } from '../proposal/palette.js';
import { draftSummary, propose } from '../proposal/propose.js';
import { type IdleProvider, idleProviders } from '../proposal/traffic.js';
import { cheaperDesign, savedDesign, tooDear, worthARound } from './cheaper.js';
import { groundedInTime } from './grounded.js';
import { failed, gate, unavailable } from './outcomes.js';
import { ask, RepairBudget } from './repair.js';
import { draftTopology, type Judged, type TopologyInputs } from './topology.js';

// AIA-07 (module 11 §2.9, A§10.5 stages A–K): one requirement becomes one checked proposal, or one question. The model
// chooses words and structure; G0, the mapper, the sizer and the engine decide every number and every verdict.

const STAGES = [
  'Reading the requirement',
  'Composing the design',
  'Sizing',
  'Checking',
  'Explaining',
];
const stage = (index: 1 | 2 | 3 | 4 | 5, name: string): PipelineEvent => ({
  type: 'stage',
  data: { stage: name, label: STAGES[index - 1] ?? name, index, total: STAGES.length },
});

const CHEAPER = { stage: 'cheaper', label: 'Looking for a cheaper structure' };

/** What the second look did, said by code with the engine's figures. */
function costNote(before: ValidResult, after: ValidResult | null, changes: string[]): string {
  const usd = ({ cost }: ValidResult) =>
    cost.status === 'AVAILABLE'
      ? `$${Math.round(cost.totalMicroUsd / 1_000_000).toLocaleString('en-US')}`
      : 'no price';
  return after === null
    ? '. Cheaper variants were tried, and none kept everything this one provides.'
    : `. It was made cheaper with every must-have still covered: ${usd(after)} a month instead of ${usd(before)}${changes.length > 0 ? ` (${changes.join('; ')})` : ''}.`;
}

/** Capabilities that count or limit each customer, which API keys and usage plans are for. */
const NEEDS_A_GATEWAY = new Set(['tenancy.rate_limiting', 'billing.usage_metering']);
const ADMISSION = 'edge.admission_control';

/** How many overloaded components are named; the checks list the rest. */
const MAX_NAMED = 3;
/** The components that stay overloaded at every size the sizer may choose, and by how much. */
export function unfitNote(
  doc: Pick<ArchitectureDoc, 'nodes'>,
  limiting: SizingResult['limiting'] = [],
): string {
  const worst = new Map<string, { actual: number; target: number; peak: boolean }>();
  for (const { check, actual, target, regime, limiting: at } of limiting) {
    if (check !== 'throughput' || at === undefined || typeof actual !== 'number') continue;
    const known = worst.get(at.nodeId);
    if (!known || actual > known.actual)
      worst.set(at.nodeId, { actual, target, peak: regime === 'peak' });
  }
  const percent = (ratio: number) => `${Math.round(ratio * 100).toLocaleString('en-US')}%`;
  const named = [...worst]
    .sort(([a, x], [b, y]) => y.actual - x.actual || (a < b ? -1 : 1))
    .slice(0, MAX_NAMED);
  const [first] = named;
  if (!first) return '';
  const parts = named.map(([id, { actual, peak }]) => {
    const name = doc.nodes.find((n) => n.id === id)?.label ?? id;
    return `${name} (${percent(actual)} of its capacity${peak ? ' at the peak' : ''})`;
  });
  return ` No available size is enough for ${parts.join(', ')}; the limit is ${percent(first[1].target)}. The closest size is used, so the design itself has to change.`;
}

/** What takes the time when the latency target is missed: more capacity was tried and does not get there. */
export function slowNote(doc: Pick<ArchitectureDoc, 'nodes'>, result: ValidResult): string {
  const missed = result.verdict.checks.flatMap((c) =>
    c.check === 'latency' && c.status === 'FAIL' && typeof c.actual === 'number' ? [c] : [],
  );
  const [worst] = missed.sort((a, b) => Number(b.actual) - Number(a.actual));
  const metrics = worst && result.regimes[worst.regime ?? 'baseline'];
  if (!worst || !metrics) return '';
  const [slowest] = metrics.latency.criticalPath
    .flatMap((id) => {
      const { read, write } = metrics.nodes[id]?.latencyMs ?? {};
      const ms = Math.max(...[read, write].map((v) => (typeof v === 'number' ? v : 0)));
      return ms > 0 ? [{ id, ms }] : [];
    })
    .sort((a, b) => b.ms - a.ms || (a.id < b.id ? -1 : 1));
  if (!slowest) return '';
  const name = doc.nodes.find((n) => n.id === slowest.id)?.label ?? slowest.id;
  const [ms, total] = [slowest.ms, Number(worst.actual)].map((v) =>
    Math.round(v).toLocaleString('en-US'),
  );
  return ` More capacity does not reach the latency target of ${worst.target} ms: ${name} alone takes ${ms} of ${total} ms, so the design itself has to change.`;
}

/** Told to the model with the rest of what the text asks for. */
const OWN_PAYMENTS =
  'this system decides on the payments itself, without an outside payment provider';
/** Said on the draft when it still has one after the second answer. */
const inventedNote = (providers: readonly { label: string }[]): string =>
  providers
    .map(
      ({ label }) =>
        ` Your text says this system decides on the payments itself, but the design calls an outside one, ${label}: remove it if there is none.`,
    )
    .join('');
/** Before the draft asks the user for the limit of a provider that nobody mentioned. */
const inventedProvider = ({ nodes }: TopologyProposal): Issue[] =>
  nodes
    .filter((n) => n.variant === 'external.payment')
    .map((n) => ({
      code: 'invented_provider',
      severity: 'error',
      ruleId: 'G0',
      message: 'The requirement names no outside payment provider',
      field: '/nodes',
      nodeId: n.id,
      hint: `Leave ${n.id} out: ${OWN_PAYMENTS}. Its service answers from its own data. Keep the rest of the design`,
    }));

/** What the design leaves out of a figure it was given, for a repair and for the note on the draft. */
function misplaced(
  doc: ArchitectureDoc,
  outside: OutsideCalls,
): { nodeId?: string; note: string; needs: string; code: string }[] {
  const owners = assignCalls(doc, outside);
  const homeless = [
    ...new Set(outside.calls.flatMap((c, i) => (owners[i] || c.words === '' ? [] : [c.words]))),
  ];
  return [
    ...(loadEnters(doc)
      ? []
      : [
          {
            code: 'missing_load',
            note: 'Your text has a load that comes in one go, but nothing in the design receives it, so its load and cost are too low.',
            needs:
              'a source.batch component that sends the files or records of the load to what processes them. Keep the rest of the design',
          },
        ]),
    ...(homeless.length === 0
      ? []
      : [
          {
            code: 'missing_service',
            note: `The design has no component for ${quoted(homeless)}, so its response time is not counted.`,
            needs: `a component of its own for each of these outside services, labelled with the same words: ${quoted(homeless)}. Keep the rest of the design`,
          },
        ]),
    ...notWaitedFor(doc, outside).map((n) => ({
      code: 'not_waited_for',
      nodeId: n.id,
      note: `Your text says somebody waits for the answer, but the design asks ${n.label} where nobody does, so its time is not in the latency.`,
      needs: `the service that answers the user calls ${n.id} itself with a sync connection, not behind a queue. Keep the rest of the design`,
    })),
    ...waitedInVain(doc, outside).map((n) => ({
      code: 'waited_in_vain',
      nodeId: n.id,
      note: `Your text says nobody waits for ${n.label}, but the design calls it while users wait, so its time is in the latency.`,
      needs: `a queue that takes this work, and a worker behind it that calls ${n.id}. Nothing that answers a user calls ${n.id}. Keep the rest of the design`,
    })),
  ];
}

type Short = ReturnType<typeof missingCompanies>[number];
const quoted = (words: readonly string[]): string => words.map((w) => `“${w}”`).join(' and ');
/** Said on the draft itself: every company that is not drawn is a call nobody pays for in the figures. */
const shortNote = (short: readonly Short[]): string =>
  short
    .map(
      ({ words, drawn }) =>
        ` The requirement says ${quoted(words)}, but the design has ${drawn}, so its load and cost are too low.`,
    )
    .join('');

const ASSUMED: readonly [pointer: string, say: (value: string | number | boolean) => string][] = [
  ['/workload/readShare', (v) => `${tidy(Number(v) * 100)}% reads`],
  ['/workload/payloadKB', (v) => `${v} KB a request`],
  ['/constraints/maxLatencyMs', (v) => `a ${v} ms latency target`],
  ['/workload/peak/multiplier', (v) => `${v}× peaks`],
  ['/workload/peak/durationSec', (v) => `peaks of ${tidy(Number(v) / 60)} minutes`],
  ['/workload/peak/perMonth', (v) => `${v} peaks a month`],
  ['/workload/batch/runsPerMonth', (v) => `${v} loads a month`],
];
const tidy = (value: number): number => Math.round(value * 100) / 100;

const NOT_USED = ' Not used from your text:';
/** What the text did not say and the draft filled in, and which of its figures the draft could not use. */
function readingNote(
  { assumed }: G0Report,
  shares: readonly StatedShare[],
  doc: ArchitectureDoc,
  origins: InputOrigins,
  unused: readonly string[],
): string {
  const filled = ASSUMED.flatMap(([pointer, say]) => {
    const given = assumed.find((a) => a.pointer === pointer);
    return given ? [say(given.value)] : [];
  });
  const { readShare } = doc.workload;
  const applied = ({ value, of }: StatedShare): boolean =>
    doc.edges.some((e, i) =>
      (['read', 'write'] as const).some((cls) => {
        const base = of === 'writes' ? 1 : cls === 'read' ? readShare : 1 - readShare;
        return (
          origins[toPointer(['edges', i, 'share', cls])] === 'draft' &&
          Math.abs((e.share?.[cls] ?? -1) - Math.min(1, value / base)) < 1e-9
        );
      }),
    );
  const left = unused.flatMap((words) => {
    const share = shares.find((s) => s.words.startsWith(words));
    return share && applied(share) ? [] : [`“${share?.words ?? words}”`];
  });
  return (
    (filled.length > 0
      ? ` Your text does not say these, so they are assumed: ${filled.join(', ')}.`
      : '') + (left.length > 0 ? `${NOT_USED} ${[...new Set(left)].join(', ')}.` : '')
  );
}

/** One draft raises at most one clarification, so its ID is the job's own: a retry raises the same one. */
const clarificationIdOf = (jobId: string): string => jobId.replace(/^job_/, 'clr_');

/** Reference ranking only: the bands of the reviewed reference systems, by their highest traffic. */
const scaleBand = ({ rps, peak }: ArchitectureDoc['workload']): 'S' | 'M' | 'L' => {
  const highest = rps * (peak?.multiplier ?? 1);
  return highest >= 10_000 ? 'L' : highest >= 200 ? 'M' : 'S';
};

/** IDs the schema cannot check: only the bundle's capabilities exist. */
function extractionIssues(spec: RequirementSpec, known: ReadonlySet<string>): Issue[] {
  const bad = (field: string): Issue => ({
    code: 'unknown_capability',
    severity: 'error',
    ruleId: 'G1',
    message: 'Not a capability of the data block',
    field,
    hint: 'An id from capabilities',
  });
  return [
    ...spec.capabilities.flatMap((c, i) => (known.has(c.id) ? [] : [bad(`/capabilities/${i}/id`)])),
    ...spec.stated.flatMap((s, i) =>
      s.subject === undefined || known.has(s.subject) ? [] : [bad(`/stated/${i}/subject`)],
    ),
  ];
}

/** Everything the sizer changed is the draft's choice. */
function sizedOrigins(
  before: ArchitectureDoc,
  after: ArchitectureDoc,
  origins: InputOrigins,
): InputOrigins {
  const out = { ...origins };
  after.nodes.forEach((node, index) => {
    const old = before.nodes.find((n) => n.id === node.id);
    if (node.tier !== old?.tier) out[toPointer(['nodes', index, 'tier'])] = 'draft';
    for (const [key, value] of Object.entries(node.config)) {
      if (old?.config[key] !== value) out[toPointer(['nodes', index, 'config', key])] = 'draft';
    }
    if (node.policies?.autoscaling && !old?.policies?.autoscaling)
      out[toPointer(['nodes', index, 'policies', 'autoscaling'])] = 'assumed';
  });
  return out;
}

export const createDraftPipeline = (prompts: PromptLibrary): Pipeline =>
  async function* runDraft(job, deps): AsyncGenerator<PipelineEvent, JobOutcome, void> {
    if (job.input.kind !== 'draft') throw new Error('Not a draft job');
    const { requirement } = job.input;
    const answers: ClarificationAnswers | null = job.input.answers ?? null;
    const { k } = deps.knowledge;
    const { bundles } = deps;
    const budget = new RepairBudget(job.remaining.repairs);

    // A · The model picks IDs from what code parsed.
    yield stage(1, 'extract');
    const known = new Set<string>(k.capabilities.map((c) => c.id));
    const extraction = await ask(deps.llm, prompts, budget, {
      task: 'extract',
      schema: requirementSpecSchema,
      projectId: job.projectId,
      data: extractData(requirement, k.capabilities),
      manifest: null,
      check: (spec) => {
        const issues = extractionIssues(spec, known);
        return issues.length > 0 ? { ok: false, issues } : { ok: true, value: spec };
      },
    });
    if (extraction.status === 'stopped') return unavailable(extraction, 'Reading the requirement');
    if (extraction.status === 'exhausted') {
      return failed('E_SCHEMA_INVALID', 'The requirement could not be read. Try rephrasing it.');
    }
    // A system that decides on payments itself calls nobody for them, whatever the extraction made of the word.
    const ownPayments = decidesPayments(requirement);
    const spec = ownPayments
      ? {
          ...extraction.value,
          capabilities: extraction.value.capabilities.filter((c) => c.id !== 'payments.checkout'),
        }
      : extraction.value;

    // B, C · Every value is resolved, defaulted or asked about by code.
    const profile =
      k.profiles.find((p) => p.domain === spec.domain) ??
      k.profiles.find((p) => p.domain === 'generic');
    if (!profile) return failed('E_INTERNAL', 'The knowledge bundle has no domain profile.');
    const reconcile = (requiredInputs: RequiredInput[]): G0Report =>
      crossCheckExtraction(requirement, spec, {
        answers,
        profile,
        requiredInputs,
        clarificationId: clarificationIdOf(job.jobId),
      });
    const base: TopologyInputs['base'] = {
      id: 'doc',
      name: 'AI draft',
      settings: {
        provider: 'aws',
        region: 'us-east-1',
        pricingSnapshotId: bundles.pricing.snapshotId,
        availabilityZones: 2,
        freeTier: false,
        purchaseOption: 'onDemand',
      },
    };
    // Whose time a number is was decided with the rest of them, without the questions still open.
    const outside = outsideCalls(requirement, reconcile([]).spans);
    const people = peopleShares(requirement);
    const plainGateway =
      !asksForGatewayFeatures(requirement) &&
      spec.capabilities.every((c) => !NEEDS_A_GATEWAY.has(c.id));
    const figuresOf = ({ resolved, spans }: G0Report): Figures => {
      const valueOf = (name: string) => resolved.find((r) => r.name === name)?.value;
      const work = spans.find(
        (s) => s.binding && 'field' in s.binding && s.binding.field === 'itemWorkMs',
      );
      const [itemWorkMs, hotKeyShare] = [valueOf('itemWorkMs'), valueOf('hotKeyShare')];
      return {
        outside,
        people,
        plainGateway,
        messagesAreTheWork: messagesAreTheWork(requirement),
        filesOpened: filesOpened(requirement, spans, valueOf('readShare') ?? 1),
        ...(itemWorkMs === undefined ? {} : { itemWorkMs }),
        ...(work ? { itemWorkWords: wordsNear(requirement, work.span) } : {}),
        ...(hotKeyShare === undefined ? {} : { hotKeyShare }),
      };
    };
    // What the design is going to need is asked for now, with everything else: a question after the design is composed
    // costs the user a second wait and a design that is thrown away.
    const loaded =
      spec.stated.some((s) => s.name === 'batchRecords') ||
      parseQuantities(requirement).some((q) => q.candidateFields.includes('batchRecords'));
    const foreseen: RequiredInput[] = [
      ...neededLimits(
        spec.capabilities,
        outside.calls.some((c) => !/\bpay|\bcard/i.test(c.words)) ||
          namedCompanies(requirement).some((c) => c.kind === 'third_party'),
      ),
      ...(loaded && /\bfiles?\b/i.test(requirement) ? [{ name: 'recordsPerFile' as const }] : []),
    ];
    let report = reconcile(foreseen);
    const inputsOf = (from: G0Report): TopologyInputs | null => {
      const inputs = draftInputs(from);
      return inputs && { ...inputs, base, resolved: from.resolved, figures: figuresOf(from) };
    };
    const inputs = inputsOf(report);
    if (!inputs) {
      yield* asking(report);
      return clarify(report);
    }
    yield gate('G0', 'pass');

    // D · The draft's own policy, and the evidence for it. Confirmed rules stay; extracted ones are added.
    const empty = { schemaVersion: '1.0' as const, ...base, nodes: [], edges: [], layout: {} };
    const traits = deriveTraits(
      spec,
      { ...empty, workload: inputs.workload, constraints: inputs.constraints },
      inputs.workload,
    );
    const subset = knowledgeSubset(k);
    const policy = proposedPolicy(job.policy, { spec, traits }, subset);
    const retrieved = withComponentFacts(
      deps.knowledge.retrieve({
        task: 'topology',
        traits: policy.traits,
        capabilities: policy.capabilities.map((c) => c.id),
        domain: spec.domain,
        scaleBand: scaleBand(inputs.workload),
        variants: [],
        dimensions: [],
        cardIds: [],
      }),
      k,
      bundles.catalog,
    );

    // G, H · Sizes a valid graph and runs every check on it, once per graph: an answer that misses a must-have goes back
    // to the model before it is accepted, on the same evidence the user would see.
    const assessed = new Map<ArchitectureDoc, Promise<Assessment>>();
    const assess = (graph: ArchitectureDoc): Promise<Assessment> => {
      const known = assessed.get(graph);
      if (known) return known;
      const fresh = assessment(graph, deps, requirement, spec, policy, subset, outside);
      assessed.set(graph, fresh);
      return fresh;
    };

    const shares = statedShares(requirement);
    // The summary has no quantities, so without the user's words the model cannot know how many companies to draw.
    const wanted = {
      ...spec,
      unmapped: [
        ...spec.unmapped,
        ...namedCompanies(requirement).flatMap((c) => c.words),
        ...shares.map((s) => s.words),
        ...outsideWords(outside),
        ...(ownPayments ? [OWN_PAYMENTS] : []),
      ],
    };

    // E, F · A valid graph from the model, or a labelled template.
    yield stage(2, 'compose');
    const graph = await draftTopology(
      job,
      deps,
      prompts,
      budget,
      wanted,
      policy,
      retrieved,
      inputs,
      async (doc) => {
        const found = await assess(doc);
        return found.ok
          ? { gaps: found.shortfalls, ...found.beyond }
          : { gaps: [], overloaded: [], overload: 0 };
      },
      (requiredInputs) => {
        const same = (a: RequiredInput) => (b: RequiredInput) =>
          a.name === b.name && a.subject === b.subject;
        report = reconcile([...foreseen, ...requiredInputs.filter((r) => !foreseen.some(same(r)))]);
        return inputsOf(report);
      },
      shares,
      ownPayments ? inventedProvider : undefined,
    );
    if (graph.status === 'stopped') return unavailable(graph, 'Composing the design');
    if (graph.status === 'missing_inputs') {
      yield* asking(report);
      return clarify(report);
    }
    if (graph.status === 'invalid') {
      yield gate('G2', 'fail', graph.issues);
      return failed('E_GRAPH_INVALID', 'No valid design came back, and no reference system fits.');
    }
    const structure =
      graph.status === 'template' ? 'degraded' : graph.repairs > 0 ? 'repaired' : 'pass';
    yield gate('G1', structure, graph.status === 'template' ? graph.issues : []);

    // The sizer's configuration is the draft, whether or not it meets the targets.
    yield stage(3, 'size');
    const first = await assess(graph.doc);
    yield stage(4, 'check');
    if (!first.ok) {
      yield gate('G2', 'fail', first.issues);
      return failed('E_GRAPH_INVALID', 'The sized design is not valid.');
    }
    // A draft that provides everything but is over its budget is asked for once more. Nothing it provides may be lost.
    const supplied = inputsOf(report);
    const again = graph.status === 'drafted' && supplied !== null && worthARound(first, job);
    if (again) yield { type: 'stage', data: { ...CHEAPER, index: 4, total: STAGES.length } };
    const cheaper = again
      ? await cheaperDesign(first, job, deps, prompts, wanted, policy, retrieved, supplied, (doc) =>
          assess(doc).then((a) => (a.ok ? a : null)),
        )
      : null;
    const drawn = cheaper?.graph ?? graph;
    const redrawn = cheaper?.checked ?? first;
    // Code's own changes need no model call. A reference template is a reviewed whole, so it stays as it is.
    // Where customers pay, the card rules expect a firewall whether or not the text says so.
    const unasked = new Set(
      asksForFirewall(requirement) || policy.capabilities.some((c) => c.id === 'payments.checkout')
        ? []
        : ['waf'],
    );
    // The model likes to add a limit at the entrance as a sensible extra. That is no reason to miss a stated budget; the
    // checks still list what is missing.
    if (
      unasked.has('waf') &&
      !asksForAdmission(requirement) &&
      policy.capabilities.every((c) => c.id !== ADMISSION || c.level !== 'must')
    )
      unasked.add(ADMISSION);
    const dear = graph.status === 'drafted' && tooDear(redrawn);
    const saved = dear
      ? await savedDesign(
          redrawn,
          job,
          deps,
          policy,
          (doc) => assess(doc).then((a) => (a.ok ? a : null)),
          unasked,
        )
      : null;
    const checked = saved?.checked ?? redrawn;
    yield gate('G2', 'pass');
    const { doc, run, covered, idle, results } = checked;
    for (const g of results) yield gate(g.gate, g.status, g.details);
    // No verdict covers a figure the design does not stand for, so the draft must not look as if one did.
    const unused = unusedFigures(requirement, report, doc, figuresOf(report), bundles.catalog);
    const note = readingNote(report, shares, drawn.doc, drawn.inputOrigins, unused);
    const partial = note.includes(NOT_USED) || misplaced(doc, outside).length > 0;
    if (partial) {
      yield gate('G0', 'warn', [
        { code: 'unused_figures', message: 'The checks do not cover every figure of the text' },
      ]);
    }

    // I · One stored proposal. From here on, nothing can take it back.
    const origin = graph.status === 'template' ? undefined : graph.origin;
    const checks: ProposalRecord['checks'] = [
      ...(partial ? [{ gate: 'G0', status: 'warn' } as const] : []),
      { gate: 'G1', status: graph.status === 'template' ? 'warn' : 'pass' },
      { gate: 'G2', status: 'pass' },
      ...results.map((g) => ({ gate: g.gate, status: g.status })),
    ];
    const { event } = await propose(job, deps, {
      doc,
      inputOrigins: sizedOrigins(drawn.doc, doc, movedOrigins(drawn.doc, doc, drawn.inputOrigins)),
      versionOrigin: graph.versionOrigin,
      diffSummary:
        draftSummary(doc, graph.status === 'template' ? graph : undefined) +
        (again || dear
          ? costNote(first.run.result, checked === first ? null : run.result, saved?.changes ?? [])
          : graph.status === 'template'
            ? ''
            : '.') +
        checked.unfit +
        checked.note +
        note,
      checks,
      checkRunId: run.runId,
      policy,
      proposedRequirement: { spec, traits },
    });
    yield event;

    // J · An explanation is extra: whatever happens to it, the proposal stands.
    yield stage(5, 'explain');
    const explained = await explain(job, deps, prompts, budget, {
      spec,
      policy,
      covered,
      idle,
      doc,
      run,
      retrieved,
      origin: origin ?? extraction.origin,
      partial,
    });
    yield gate('G7', explained.complete ? 'pass' : 'degraded', explained.details);
    yield { type: 'partial_result', data: { kind: 'claims', ref: explained.reportId } };
    return {
      status: explained.complete ? 'succeeded' : 'degraded',
      result: { type: 'report', id: explained.reportId },
    };
  };

type Detail = { code: string; message: string };
type Assessment =
  | { ok: false; issues: Issue[] }
  | {
      ok: true;
      doc: ArchitectureDoc;
      run: RunRef;
      covered: ReturnType<typeof coverage>;
      idle: IdleProvider[];
      /** Must-haves the graph does not provide, for a repair. */
      shortfalls: Issue[];
      /** Components so overloaded that another structure is worth asking for. */
      beyond: Pick<Judged, 'overloaded' | 'overload'>;
      /** What stays overloaded at every size, in words; empty when the sizes are enough. */
      unfit: string;
      /** Which companies the requirement names are not drawn, in words; empty when all are. */
      note: string;
      /** Best-practice findings of the highest severity. */
      serious: number;
      results: { gate: 'G3' | 'G4' | 'G5'; status: 'pass' | 'warn'; details: Detail[] }[];
    };

/**
 * From here on an overload is a matter of structure. Below it, a slower peak, a cheaper gateway or a user's own figure
 * may settle it, and another call for a design would mostly be wasted.
 */
const SERIOUS_LOAD = 1.5;

/** Components that a sized design still overloads badly. The model is told where and what feeds them, never by how much. */
function beyondSizes(
  doc: ArchitectureDoc,
  result: ValidResult,
): Pick<Judged, 'overloaded' | 'overload'> {
  const load = new Map<string, number>();
  for (const { nodes } of Object.values(result.regimes))
    for (const [id, { rho }] of Object.entries(nodes))
      if (typeof rho === 'number') load.set(id, Math.max(load.get(id) ?? 0, rho));
  const beyond = doc.nodes.filter((n) => (load.get(n.id) ?? 0) >= SERIOUS_LOAD);
  return {
    overload: Math.max(0, ...beyond.map((n) => load.get(n.id) ?? 0)),
    overloaded: beyond.map((n): Issue => {
      const callers = [
        ...new Set(doc.edges.filter((e) => e.target === n.id).map((e) => e.source)),
      ].join(', ');
      return {
        code: 'overload',
        severity: 'error',
        ruleId: 'G3',
        message: `${n.id} is overloaded at every size`,
        field: '/edges',
        nodeId: n.id,
        hint: isOutside(n)
          ? `More work than this provider accepts reaches it, from ${callers}. Let a queue level the work, and give a connection that takes only some of it its \`traffic\`. Never drop work that must reach it`
          : `No size of it is enough for the work from ${callers}. Check that the same work does not arrive twice and that each connection has the right \`traffic\`; else use a variant without this limit, or share the work out`,
      };
    }),
  };
}

/** Rules about sizes and time windows: drawing the system differently is not what fixes them. */
const NOT_STRUCTURAL = new Set(['TR-10']);

/** Stages G and H (§2.9) on one graph: the sizer's as-built design, then G2 to G5 on it, under the draft's policy. */
async function assessment(
  graph: ArchitectureDoc,
  deps: PipelineDeps,
  /** The user's own words, for what the extraction does not count. */
  requirement: string,
  spec: RequirementSpec,
  policy: PolicyContext,
  subset: ReturnType<typeof knowledgeSubset>,
  outside: OutsideCalls,
): Promise<Assessment> {
  const { bundles } = deps;
  const sizing = await deps.optimizer.sizeAll(
    { doc: graph },
    {
      regimes: [],
      feasibilityMode: graph.constraints.feasibilityMode,
      enforceBudget: true,
      locks: [],
    },
    policy,
  );
  const { doc } = sizing.asBuilt.input;
  const issues = (await deps.engine.validate(doc)).filter((i) => i.severity === 'error');
  if (issues.length > 0) return { ok: false, issues };
  const checked = await deps.engine.run({ doc });
  if (!checked.ok) return checked;
  const { run } = checked;

  const misses = run.result.verdict.checks.flatMap((c): Detail[] =>
    c.status === 'FAIL'
      ? [
          {
            code: c.check,
            message: `${c.check}${c.regime ? ` at ${c.regime}` : ''}${c.limiting ? `: ${c.limiting.nodeId}` : ''} misses its target`,
          },
        ]
      : c.status === 'UNAVAILABLE'
        ? [{ code: c.check, message: `${c.check} could not be checked` }]
        : [],
  );
  const idle = idleProviders(doc, run.result, policy, bundles);
  const unused = idle.map(({ nodeId, capability }): Detail => ({
    code: 'low_traffic',
    message: `${nodeId} gets almost none of the customers' traffic although ${capability} needs it: load and cost may be understated`,
  }));
  const covered = coverage(spec, doc, run.result, subset, policy, bundles);
  const missing = covered.capabilities.filter((c) => c.status === 'gap');
  const short = missingCompanies(requirement, doc);
  const invented = decidesPayments(requirement)
    ? doc.nodes.filter((n) => n.standsFor === 'payment')
    : [];
  const left = misplaced(doc, outside);
  const violated = (covered.rules ?? []).filter((r) => r.status === 'violated');
  const gaps = [
    ...missing.map((c): Detail => ({ code: c.id, message: c.reason ?? 'Not covered' })),
    ...violated.map((r): Detail => ({ code: r.ruleId, message: r.reason ?? 'Violated' })),
    ...short.map((s): Detail => ({ code: 'missing_company', message: shortNote([s]).trim() })),
    ...invented.map((n): Detail => ({
      code: 'invented_provider',
      message: inventedNote([n]).trim(),
    })),
    ...left.map((m): Detail => ({ code: m.code, message: m.note })),
  ];
  const found = checklist(doc, run.result, policy, subset, bundles);
  const findings = found.map((f): Detail => ({
    code: f.item,
    message: typeof f.message === 'string' ? f.message : f.item,
  }));

  const shortfall = (code: string, reason: string, needs: string): Issue => ({
    code,
    severity: 'error',
    ruleId: 'G4',
    message: reason,
    field: '/edges',
    hint: `${reason}. Needed: ${needs}`,
  });
  const capability = (id: string) => subset.capabilities.find((c) => c.id === id)?.description;
  const shortfalls = [
    ...missing
      .filter((c) => c.level === 'must')
      .map((c) => shortfall(c.id, c.reason ?? 'not provided', capability(c.id) ?? c.id)),
    ...violated
      .filter((r) => !NOT_STRUCTURAL.has(r.ruleId))
      .map((r) =>
        shortfall(
          r.ruleId,
          r.reason ?? 'not kept',
          subset.rules.find((rule) => rule.ruleId === r.ruleId)?.then ?? r.ruleId,
        ),
      ),
    ...invented.map((n) =>
      shortfall(
        'invented_provider',
        `The requirement names no outside payment provider, and ${n.id} is one`,
        `leave ${n.id} out: ${OWN_PAYMENTS}. Its service answers from its own data. Keep the rest of the design`,
      ),
    ),
    ...short.map((s) =>
      shortfall(
        'missing_company',
        `The requirement says ${quoted(s.words)}, and the design draws fewer`,
        `a component of its own for each of these companies, all called by the same service in the same way. Keep the rest of the design`,
      ),
    ),
    ...left.map((m) => shortfall(m.code, m.note, m.needs)),
    ...idle.map((i) =>
      shortfall(
        'low_traffic',
        `${i.nodeId} is not on the path of customer requests`,
        `connect the service that handles the customers' requests so that their work reaches ${i.nodeId}`,
      ),
    ),
  ];
  const results = [
    { gate: 'G3' as const, details: [...misses, ...unused] },
    { gate: 'G4' as const, details: gaps },
    { gate: 'G5' as const, details: findings },
  ].map((g) => ({ ...g, status: g.details.length > 0 ? ('warn' as const) : ('pass' as const) }));
  const serious = found.filter((f) => f.severity === 'error').length;
  const unfit = unfitNote(doc, sizing.limiting);
  const note =
    slowNote(doc, run.result) +
    shortNote(short) +
    inventedNote(invented) +
    left.map((m) => ` ${m.note}`).join('');
  const beyond = beyondSizes(doc, run.result);
  return { ok: true, doc, run, covered, idle, shortfalls, beyond, unfit, note, serious, results };
}

function* asking(report: G0Report): Generator<PipelineEvent, void, void> {
  yield gate(
    'G0',
    'warn',
    (report.clarification?.items ?? []).map((i) => ({ code: i.kind, message: i.message })),
  );
}

/** The question is the whole result: no graph is made from an open one. */
function clarify({ clarification }: G0Report): JobOutcome {
  if (!clarification) return failed('E_INTERNAL', 'The requirement has no usable values.');
  return {
    status: 'succeeded',
    result: { type: 'clarification', id: clarification.clarificationId, clarification },
  };
}

async function explain(
  job: JobContext,
  deps: PipelineDeps,
  prompts: PromptLibrary,
  budget: RepairBudget,
  draft: {
    spec: RequirementSpec;
    policy: PolicyContext;
    covered: ReturnType<typeof coverage>;
    idle: IdleProvider[];
    doc: ArchitectureDoc;
    run: RunRef;
    retrieved: ReturnType<typeof withComponentFacts>;
    origin: RenderedAnswer['origin'];
    /** The verdict does not cover every figure of the text. */
    partial: boolean;
  },
): Promise<{
  complete: boolean;
  reportId: string;
  details: { code: string; message: string }[];
}> {
  const { spec, policy, covered, idle, doc, run, retrieved } = draft;
  const { catalog } = deps.bundles;
  const runs = [{ runId: run.runId, result: run.result }];
  const issued = issueClaims(runs);
  const bindings = bindFacts(
    retrieved.facts,
    [{ optionId: 'draft', doc }],
    catalog,
    deps.knowledge.k.cards,
  );
  const bound = new Set(bindings.map((b) => b.factId));
  const facts = retrieved.facts.filter((f) => bound.has(f.factId));
  const context: GroundingContext = {
    issuedClaims: issued,
    bindings,
    requiredDimensions: [],
    allowList: allowList(
      catalog,
      doc.nodes.map((n) => n.id),
    ),
  };
  const input: RenderInput = {
    issued,
    runs,
    facts,
    names: Object.fromEntries(doc.nodes.map((n) => [n.id, n.label])),
  };
  // The verdict already states the failed checks, and the budget check states the cost.
  const open = issued.filter(
    (c) => c.comparator !== 'violates' && !(c.subject === 'design' && c.metric === 'monthlyCost'),
  );
  const data = draftExplainData(
    spec,
    policy,
    covered,
    doc.nodes.map((n) => ({ id: n.id, label: n.label, variant: nameOf(n) })),
    claimCatalog(open, spec.summary, doc.nodes, run.result),
    facts,
  );
  const answer = await groundedInTime(job.signal, deps.llm, prompts, budget, {
    task: 'draft_explain',
    projectId: job.projectId,
    data,
    manifest: retrieved.manifest,
    context,
  }).catch(() => null);
  const grounded = answer?.grounded ?? null;
  const origin = answer?.origin ?? draft.origin;
  const verdict = renderVerdict(
    run.result,
    input,
    'draft',
    idle.map((i) => i.nodeId),
    draft.partial,
  );
  // A check and a measurement can be the same figure, and the verdict may state it already: each is shown once.
  const figures = renderAnswer(
    {
      accepted: {
        claimIds: grounded ? unstated(grounded.accepted.claimIds, input, verdict) : [],
        prosCons: [],
        notes: [],
      },
      withheld: grounded?.withheld ?? [],
    },
    { ...input, issued: open },
    origin,
  );
  const laidOut = layOut({
    decided: verdict,
    context: [],
    figures: figures.segments,
    notes: grounded?.accepted.notes ?? [],
    facts,
  });
  const reportId = await deps.store.saveReport({
    scenarioSetId: 'none',
    question: spec.summary,
    narrative: {
      ...figures,
      withheldClaims: figures.withheldClaims + laidOut.dropped,
      segments: sections([
        laidOut.segments,
        grounded ? [] : [{ kind: 'text', text: EXPLANATION_UNAVAILABLE }],
      ]),
    },
    status: grounded ? 'complete' : 'degraded',
    versions: { ...run.result.versions, knowledge: retrieved.manifest.knowledgeDigest },
  });
  return {
    complete: grounded !== null,
    reportId,
    details: grounded
      ? []
      : [
          {
            code: answer?.status === 'stopped' ? answer.code : 'E_EXPLANATION',
            message: 'The explanation is unavailable; the proposal is not affected',
          },
        ],
  };
}
