import {
  type ArchitectureDoc,
  type ClarificationAnswers,
  type G0Report,
  type GroundingContext,
  type InputOrigins,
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
  movedOrigins,
  toPointer,
  type ValidResult,
} from '@systemcraft/domain';
import { deriveTraits, knowledgeSubset, proposedPolicy } from '@systemcraft/knowledge';
import { allowList, checklist, coverage, crossCheckExtraction } from '@systemcraft/quality';
import { bindFacts } from '../claims/bindings.js';
import { claimCatalog } from '../claims/catalog.js';
import { EXPLANATION_UNAVAILABLE, renderVerdict, withDecision } from '../claims/decision.js';
import { issueClaims } from '../claims/issue.js';
import { renderAnswer, type RenderInput } from '../claims/render.js';
import { draftExplainData } from '../context/explain.js';
import { extractData } from '../context/extract.js';
import { withComponentFacts } from '../context/topology.js';
import type { PromptLibrary } from '../prompts.js';
import { draftInputs } from '../proposal/inputs.js';
import type { RequiredInput } from '../proposal/map.js';
import { nameOf } from '../proposal/palette.js';
import { draftSummary, propose } from '../proposal/propose.js';
import { type IdleProvider, idleProviders } from '../proposal/traffic.js';
import { cheaperDesign, savedDesign, tooDear, worthARound } from './cheaper.js';
import { askGrounded } from './grounded.js';
import { failed, gate, unavailable } from './outcomes.js';
import { ask, RepairBudget } from './repair.js';
import { draftTopology, type TopologyInputs } from './topology.js';
import { beforeWrapUp } from './wrap-up.js';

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
    const spec = extraction.value;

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
    let report = reconcile([]);
    const inputsOf = (from: G0Report): TopologyInputs | null => {
      const inputs = draftInputs(from);
      return inputs && { ...inputs, base, resolved: from.resolved };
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
      const fresh = assessment(graph, deps, spec, policy, subset);
      assessed.set(graph, fresh);
      return fresh;
    };

    // E, F · A valid graph from the model, or a labelled template.
    yield stage(2, 'compose');
    const graph = await draftTopology(
      job,
      deps,
      prompts,
      budget,
      spec,
      policy,
      retrieved,
      inputs,
      async (doc) => {
        const found = await assess(doc);
        return found.ok ? found.shortfalls : [];
      },
      (requiredInputs) => {
        report = reconcile(requiredInputs);
        return inputsOf(report);
      },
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
      ? await cheaperDesign(first, job, deps, prompts, spec, policy, retrieved, supplied, (doc) =>
          assess(doc).then((a) => (a.ok ? a : null)),
        )
      : null;
    const drawn = cheaper?.graph ?? graph;
    const redrawn = cheaper?.checked ?? first;
    // Code's own changes need no model call. A reference template is a reviewed whole, so it stays as it is.
    const dear = graph.status === 'drafted' && tooDear(redrawn);
    const saved = dear
      ? await savedDesign(redrawn, job, deps, policy, (doc) =>
          assess(doc).then((a) => (a.ok ? a : null)),
        )
      : null;
    const checked = saved?.checked ?? redrawn;
    yield gate('G2', 'pass');
    const { doc, run, covered, idle, results } = checked;
    for (const g of results) yield gate(g.gate, g.status, g.details);

    // I · One stored proposal. From here on, nothing can take it back.
    const origin = graph.status === 'template' ? undefined : graph.origin;
    const checks: ProposalRecord['checks'] = [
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
          : ''),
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
      /** Best-practice findings of the highest severity. */
      serious: number;
      results: { gate: 'G3' | 'G4' | 'G5'; status: 'pass' | 'warn'; details: Detail[] }[];
    };

/** Rules about sizes and time windows: drawing the system differently is not what fixes them. */
const NOT_STRUCTURAL = new Set(['TR-10']);

/** Stages G and H (§2.9) on one graph: the sizer's as-built design, then G2 to G5 on it, under the draft's policy. */
async function assessment(
  graph: ArchitectureDoc,
  deps: PipelineDeps,
  spec: RequirementSpec,
  policy: PolicyContext,
  subset: ReturnType<typeof knowledgeSubset>,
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
  const violated = (covered.rules ?? []).filter((r) => r.status === 'violated');
  const gaps = [
    ...missing.map((c): Detail => ({ code: c.id, message: c.reason ?? 'Not covered' })),
    ...violated.map((r): Detail => ({ code: r.ruleId, message: r.reason ?? 'Violated' })),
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
  return { ok: true, doc, run, covered, idle, shortfalls, serious, results };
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
  const answer = await beforeWrapUp(
    askGrounded(deps.llm, prompts, budget, {
      task: 'draft_explain',
      projectId: job.projectId,
      data,
      manifest: retrieved.manifest,
      context,
    }).catch(() => null),
    job.signal,
  );
  const grounded = answer?.grounded ?? null;
  const origin = answer?.origin ?? draft.origin;
  const explanation: RenderedAnswer = grounded
    ? renderAnswer(grounded, { ...input, issued: open }, origin)
    : { segments: [{ kind: 'text', text: EXPLANATION_UNAVAILABLE }], withheldClaims: 0, origin };
  const reportId = await deps.store.saveReport({
    scenarioSetId: 'none',
    question: spec.summary,
    narrative: withDecision(
      renderVerdict(
        run.result,
        input,
        'draft',
        idle.map((i) => i.nodeId),
      ),
      explanation,
    ),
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
