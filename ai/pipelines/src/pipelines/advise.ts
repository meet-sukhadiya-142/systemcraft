import {
  type AdvisorPlan,
  advisorPlanSchema,
  AppError,
  type ArchitectureDoc,
  type BasisRequest,
  type GroundingContext,
  type IssuedClaim,
  type JobOutcome,
  type OptionRef,
  type Pipeline,
  type PipelineDeps,
  type PipelineEvent,
  type RenderedAnswer,
  type RenderedSegment,
  type ScenarioRequest,
  type ScenarioSet,
  type ScenarioSpec,
} from '@systemcraft/domain';
import { FACT_DIMENSIONS } from '@systemcraft/knowledge';
import { allowList } from '@systemcraft/quality';
import { bindConceptFacts, bindFacts } from '../claims/bindings.js';
import { claimCatalog } from '../claims/catalog.js';
import {
  EXPLANATION_UNAVAILABLE,
  renderDecision,
  renderFirstLimit,
  renderLargestCost,
  renderVerdict,
} from '../claims/decision.js';
import { type ClaimRun, issueClaims } from '../claims/issue.js';
import { renderAnswer, type RenderInput, unstated } from '../claims/render.js';
import { answerData, planData } from '../context/advise.js';
import type { PromptLibrary } from '../prompts.js';
import { askGrounded } from './grounded.js';
import { checkPlan, type Operations, planInputs, type PlanInputs } from './plan.js';
import { ask, RepairBudget } from './repair.js';
import { explainSet } from './report.js';
import { beforeWrapUp } from './wrap-up.js';

// AIA-08 (module 11 §2.10, A§10.6): a question becomes a checked, read-only plan, the plan becomes stored evidence, and
// the answer is written from that evidence. The model never sees a value, runs a failure test or changes a design.

const STEPS = 3;
/** Claims offered for an answer, and facts behind it: what a 1,500-token answer can use, with room to choose. */
const MAX_CLAIMS = 60;
const MAX_FACTS = 120;

const TEXT = {
  outOfScope:
    'I can only answer questions about this design, its checked results and the reviewed knowledge cards. This question needs something else, so I have not guessed.',
  noDesign:
    'This question needs a saved design without errors. Save or fix the design, then ask again. Questions about concepts work without one.',
  noPlan:
    'I could not turn this question into safe steps, so nothing was run. Name the component and what you want to know, for example whether a larger database would help.',
  noEvidence: 'The reviewed knowledge cards do not answer this question.',
  notRun:
    'One of the steps could not be calculated for this design, so it is missing from this answer.',
};

const stage = (name: string, label: string, index: number): PipelineEvent => ({
  type: 'stage',
  data: { stage: name, label, index, total: STEPS },
});
const say = (text: string): RenderedSegment[] => [{ kind: 'text', text }];

/** Results that belong together, with claim IDs no other group has. */
interface Evidence {
  about: string;
  issued: IssuedClaim[];
  runs: ClaimRun[];
  names: Record<string, string>;
  options: { optionId: string; label: string; findings: string[] }[];
  docs: { optionId: string; doc: ArchitectureDoc }[];
  /** What code says about these results before anything the model adds. */
  lead: RenderedSegment[];
}

const labels = (doc: ArchitectureDoc) => Object.fromEntries(doc.nodes.map((n) => [n.id, n.label]));

/** Stored option runs as evidence; `lead` gets the finished claims to render figures from. */
async function evidenceOf(
  deps: PipelineDeps,
  key: string,
  about: string,
  options: readonly {
    optionId: string;
    label: string;
    runId: string | null;
    notes?: readonly string[];
  }[],
  comparison: Parameters<typeof issueClaims>[1],
  lead: (input: RenderInput) => RenderedSegment[],
): Promise<Evidence> {
  const runs: ClaimRun[] = [];
  const docs: Evidence['docs'] = [];
  const names: Record<string, string> = {};
  for (const { optionId, runId } of options) {
    if (runId === null) continue;
    const run = await deps.engine.getRun(runId);
    runs.push({ optionId, runId, result: run.result });
    docs.push({ optionId, doc: run.input.doc });
    Object.assign(names, labels(run.input.doc));
  }
  for (const { optionId, label } of options) names[optionId] = label;
  const issued = issueClaims(runs, comparison).map((c) => ({
    ...c,
    claimId: `${key}${c.claimId}`,
  }));
  return {
    about,
    issued,
    runs,
    names,
    options: options.map(({ optionId, label, notes }) => ({
      optionId,
      label,
      findings: findingsOf(notes ?? []),
    })),
    docs,
    lead: lead({ issued, runs, facts: [], names }),
  };
}

/** What the scenario found about an option, such as writes bound to the primary. Its figures are claims, not text. */
const findingsOf = (notes: readonly string[]): string[] =>
  notes.map((note) => note.replace(/ \([\d.,]+\)/g, '')).filter((note) => !/\d/.test(note));

/** The findings that answer "would this fix it?", in the scenario's own words. */
const blockers = (set: ScenarioSet): RenderedSegment[] =>
  set.options.flatMap(({ label, notes }) =>
    findingsOf(notes)
      .filter((note) => note.startsWith('cannot fix'))
      .flatMap((note) => say(` ${label}: ${note}.`)),
  );

const setEvidence = (
  deps: PipelineDeps,
  key: string,
  about: string,
  set: ScenarioSet,
  decision = true,
) =>
  evidenceOf(
    deps,
    key,
    about,
    set.options,
    { scenarioSetId: set.scenarioSetId, deltas: set.comparison.deltas },
    (input) => (decision ? [...renderDecision(set, input), ...blockers(set)] : []),
  );

const BANDS = {
  idle: 'has no traffic',
  healthy: 'is in the Healthy band, shown in green',
  warning: 'is in the Warning band, shown in amber: it still copes, with little room to spare',
  critical: 'is in the Critical band, shown in red: it has no safe room left',
  elastic: 'scales with its load, so it has no band',
} as const;

/** The state behind each figure the question asks about, in the words and colours of the canvas. */
function bandsOf(
  { regimes }: ClaimRun['result'],
  asked: readonly IssuedClaim[],
  names: Readonly<Record<string, string>>,
): RenderedSegment[] {
  const seen = new Set<string>();
  const parts = asked.flatMap(({ subject, regime }) => {
    const node = regimes[regime ?? 'baseline']?.nodes[subject];
    if (!node || seen.has(subject)) return [];
    seen.add(subject);
    return [`${names[subject] ?? subject} ${BANDS[node.health]}.`];
  });
  return parts.length > 0 ? say(parts.join(' ')) : [];
}

/** Requests a scenario service may refuse for this design; anything else ends the job. */
const REFUSALS = new Set(['E_VALIDATION', 'E_GRAPH_INVALID', 'E_ENGINE_TIMEOUT']);

/** The options a scenario set offers to a comparison of several alternatives. */
const contenders = (set: ScenarioSet): OptionRef[] => {
  const usable = set.options.filter((o) => o.runId !== null && !o.blocked);
  const sized = usable.filter((o) => o.kind === 'swapped_sized');
  const chosen =
    set.kind === 'scaling'
      ? usable.filter((o) => o.kind === 'vertical' || o.kind === 'horizontal')
      : sized.length > 0
        ? sized
        : usable.filter((o) => o.kind === 'swapped');
  return chosen.map(({ optionId }) => ({
    kind: 'scenario_option',
    scenarioSetId: set.scenarioSetId,
    optionId,
  }));
};

interface Executed {
  surge: ScenarioSet | null;
  sets: { about: string; set: ScenarioSet }[];
  comparison: ScenarioSet | null;
  cheaper: Evidence | null;
  refused: boolean;
  refs: { tool: string; ref: string }[];
}

/** Step 3: the same services as the UI, every alternative forked from the same base at the same load. */
async function execute(
  operations: Operations,
  base: BasisRequest,
  intent: AdvisorPlan['intent'],
  baseline: Baseline,
  deps: PipelineDeps,
): Promise<Executed> {
  const out: Executed = {
    surge: null,
    sets: [],
    comparison: null,
    cheaper: null,
    refused: false,
    refs: [],
  };
  const run = async (tool: string, request: ScenarioRequest): Promise<ScenarioSet | null> => {
    try {
      const set = await deps.scenarios.run(request);
      out.refs.push({ tool, ref: set.scenarioSetId });
      return set;
    } catch (error) {
      if (!(error instanceof AppError) || !REFUSALS.has(error.code)) throw error;
      out.refused = true;
      return null;
    }
  };
  const { surge, scaling, swaps } = operations;
  // A question's own load replaces the one on screen: a surge is never applied to a surged design.
  const basis: BasisRequest = surge
    ? { versionId: base.versionId, surge: { multiplier: surge.multiplier, mode: surge.mode } }
    : base;
  if (surge) {
    out.surge = await run('runSurge', {
      kind: 'surge',
      basis: { versionId: base.versionId },
      spec: surge,
    });
  }
  const name = (id: string) => baseline.names[id] ?? id;
  for (const nodeId of scaling) {
    const set = await run('compareScaling', { kind: 'scaling', basis, nodeId });
    if (set) out.sets.push({ about: `Sizes of ${name(nodeId)}`, set });
  }
  for (const target of swaps) {
    const set = await run('swapComponent', { kind: 'swap', basis, target });
    const site = 'nodeId' in target ? name(target.nodeId) : target.edgeId;
    if (set) out.sets.push({ about: `Replacing ${site}`, set });
  }
  if (intent === 'compare_options') {
    const options = out.sets.flatMap(({ set }) => contenders(set)).slice(0, 4);
    out.comparison =
      out.sets.length > 1 && options.length > 1
        ? await run('compare', { kind: 'compare', target: basis, options })
        : (out.sets[0]?.set ?? null);
  }
  if (operations.findCheaper) out.cheaper = await cheaper(baseline, deps, out.refs);
  return out;
}

interface Baseline {
  runId: string;
  doc: ArchitectureDoc;
  names: Record<string, string>;
}

/** `findCheaper`: the certified search with the job's small allowance. What it proved is said by code. */
async function cheaper(
  baseline: Baseline,
  deps: PipelineDeps,
  refs: Executed['refs'],
): Promise<Evidence> {
  const { result: baseResult } = await deps.engine.getRun(baseline.runId);
  const scope = await deps.optimizer.declareScope(
    {
      runId: baseline.runId,
      inputHash: baseResult.inputHash,
      resultHash: baseResult.resultHash,
      result: baseResult,
    },
    {},
  );
  const stream = deps.optimizer.search(scope);
  // The port stores each candidate itself; the stream only has to be read to its end.
  const candidates = stream.candidates[Symbol.asyncIterator]();
  while (!(await candidates.next()).done);
  const { result } = await stream.done;
  refs.push({ tool: 'findCheaper', ref: scope.scopeId });
  const found =
    result.status === 'OPTIMAL'
      ? result.winnerRunId
      : result.status === 'INCOMPLETE'
        ? (result.bestVerifiedRunId ?? null)
        : null;
  const costOf = async (runId: string) => {
    const { cost } = (await deps.engine.getRun(runId)).result;
    return cost.status === 'AVAILABLE' ? cost.totalMicroUsd : null;
  };
  const [now, then] = [await costOf(baseline.runId), found && (await costOf(found))];
  const less = now !== null && typeof then === 'number' && then < now;
  const conclusion = {
    OPTIMAL: less
      ? 'The search found a design that meets every target and costs less than this one. It is the cheapest one among the changes it covers.'
      : 'No covered change gives a design that meets every target and costs less than this one.',
    INFEASIBLE: 'No design among the changes the search covers meets every target.',
    INCOMPLETE: found
      ? 'The search stopped early. The best design it had checked by then meets every target, but it may not be the cheapest.'
      : 'The search stopped early and had not found a design that meets every target.',
  }[result.status];
  return evidenceOf(
    deps,
    'f',
    'Search for a cheaper design',
    [
      { optionId: 'current', label: 'This design', runId: baseline.runId },
      ...(found && found !== baseline.runId
        ? [{ optionId: 'cheaper', label: 'Design found by the search', runId: found }]
        : []),
    ],
    undefined,
    (input) => {
      const costs = input.issued.filter(
        (c) => c.subject === 'design' && c.metric === 'monthlyCost',
      );
      const accepted = { claimIds: costs.map((c) => c.claimId), prosCons: [], notes: [] };
      return [
        ...say(`${conclusion} `),
        ...renderAnswer({ accepted, withheld: [] }, input, 'fixture').segments,
      ];
    },
  );
}

/** `suggestScenarios`: what-ifs worth a click for this design, chosen by code. */
function suggestions(
  known: PlanInputs,
  result: ClaimRun['result'],
  current: BasisRequest,
): ScenarioSpec[] {
  const limit = result.ceilings.breaksAtNodeId;
  const swap = known.swaps.find((s) => 'nodeId' in s && s.nodeId === limit) ?? known.swaps[0];
  return [
    ...(current.surge
      ? []
      : [{ kind: 'surge' as const, multiplier: 3, mode: 'sustained' as const }]),
    ...(limit !== undefined && known.scalable.includes(limit)
      ? [{ kind: 'scaling' as const, nodeId: limit }]
      : []),
    ...(swap ? [{ kind: 'swap' as const, ...swap }] : []),
  ];
}

/** Whether the question names a component by its ID or label. */
const mentions = (question: string, { id, label }: { id: string; label: string }): boolean => {
  const words = ` ${question.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  return [id, label].some((name) => {
    const plain = name
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
    return plain !== '' && words.includes(` ${plain} `);
  });
};

/** Variants that only one of two designs runs. */
function changed(docs: Evidence['docs']): string[] {
  const [a, b] = docs.map(({ doc }) => new Set(doc.nodes.map((n) => n.variant)));
  if (!a || !b) return [];
  return [...[...a].filter((v) => !b.has(v)), ...[...b].filter((v) => !a.has(v))];
}

/** The claims worth offering: whole-design figures, comparisons, failures and components the question or plan names. */
function relevant(issued: readonly IssuedClaim[], named: ReadonlySet<string>): IssuedClaim[] {
  const rank = (c: IssuedClaim) =>
    named.has(c.claimId)
      ? 0
      : c.operand.kind === 'delta' || c.subject === 'design'
        ? 1
        : named.has(c.subject) || c.comparator === 'violates'
          ? 2
          : 3;
  return [...issued].sort((a, b) => rank(a) - rank(b));
}

export const createAdvisorPipeline = (prompts: PromptLibrary): Pipeline =>
  async function* runAdvisor(job, deps): AsyncGenerator<PipelineEvent, JobOutcome, void> {
    if (job.input.kind !== 'advise' || job.input.threadId === undefined) {
      throw new Error('Not an advise job with a thread');
    }
    const { question, threadId } = job.input;
    // A retry after a crash finds what its first attempt saved.
    const saved = job.checkpoint['answer'];
    if (typeof saved === 'object' && saved !== null && 'id' in saved && 'status' in saved) {
      return {
        status: saved.status === 'complete' ? 'succeeded' : 'degraded',
        result: { type: 'advisor_message', id: String(saved.id) },
      };
    }
    const message = { threadId, versionId: job.baseVersionId };
    if (job.checkpoint['question'] === undefined) {
      const id = await deps.store.saveAdvisorMessage({
        ...message,
        role: 'user',
        question,
        createdAt: new Date().toISOString(),
      });
      await deps.checkpoint.save('question', id);
    }
    const budget = new RepairBudget(job.remaining.repairs);
    const finish = async (
      answer: RenderedAnswer,
      complete: boolean,
      extra: Record<string, unknown> = {},
      error?: JobOutcome['error'],
    ): Promise<JobOutcome> => {
      const id = await deps.store.saveAdvisorMessage({
        ...message,
        role: 'assistant',
        answer,
        createdAt: new Date().toISOString(),
        ...extra,
      });
      await deps.checkpoint.save('answer', { id, status: complete ? 'complete' : 'degraded' });
      return {
        status: complete ? 'succeeded' : 'degraded',
        result: { type: 'advisor_message', id },
        ...(error ? { error } : {}),
      };
    };

    // 1, 2 · The model picks IDs; the whole plan is checked before anything runs.
    yield stage('plan', 'Understanding the question', 1);
    const { baseline } = job;
    const doc = baseline?.input.doc ?? null;
    const base = baseline && (await deps.engine.getRun(baseline.runId));
    const issued = base ? issueClaims([{ runId: base.runId, result: base.result }]) : [];
    const claims = base && doc ? claimCatalog(issued, question, doc.nodes, base.result) : [];
    const known = planInputs(
      question,
      doc,
      deps.bundles,
      claims,
      deps.knowledge.conceptCatalog(),
      job.policy.locks,
    );
    const planned = await ask(deps.llm, prompts, budget, {
      task: 'advisor_plan',
      schema: advisorPlanSchema,
      projectId: job.projectId,
      data: planData(question, doc, known, job.history ?? []),
      manifest: null,
      check: (plan) => {
        const checked = checkPlan(plan, known);
        return checked.ok ? { ok: true, value: { plan, ...checked } } : checked;
      },
    });
    const { origin } = planned;
    const plain = (text: string): RenderedAnswer => ({
      segments: say(text),
      withheldClaims: 0,
      origin,
    });
    if (planned.status === 'stopped') {
      return {
        status: planned.reason === 'blocked' ? 'blocked' : 'failed',
        result: null,
        error: { code: planned.code, message: 'The question could not be read by the AI service.' },
      };
    }
    if (planned.status === 'exhausted') {
      yield {
        type: 'gate',
        data: {
          gate: 'G1',
          status: 'fail',
          details: planned.issues.slice(0, 50).map((i) => ({ code: i.code, message: i.message })),
        },
      };
      return finish(
        plain(TEXT.noPlan),
        false,
        {},
        {
          code: 'E_PLAN_INVALID',
          message: 'No valid plan: nothing was run.',
        },
      );
    }
    const { plan, operations, needsDesign } = planned.value;
    yield {
      type: 'gate',
      data: { gate: 'G1', status: planned.repairs > 0 ? 'repaired' : 'pass', details: [] },
    };
    if (plan.intent === 'out_of_scope' || plan.steps.length === 0) {
      return finish(plain(TEXT.outOfScope), true, { plan });
    }
    if (needsDesign && (!baseline || !base || !doc || job.baseVersionId === null)) {
      return finish(plain(TEXT.noDesign), true, { plan });
    }

    // 3 · Stored results only.
    yield stage('run', 'Calculating', 2);
    const evidence: Evidence[] = [];
    let executed: Executed | null = null;
    if (needsDesign && base && doc && job.baseVersionId !== null) {
      const names = labels(doc);
      const view: BasisRequest = job.basis ?? { versionId: job.baseVersionId };
      executed = await execute(
        operations,
        view,
        plan.intent,
        { runId: base.runId, doc, names },
        deps,
      );
      const { comparison } = executed;
      if (comparison) {
        yield stage('answer', 'Explaining the comparison', 3);
        const told = await explainSet(job, deps, prompts, budget, comparison, question);
        yield told.event;
        const reportId = await deps.store.saveReport(told.report);
        return finish(told.narrative, told.complete, {
          plan,
          toolResults: [...executed.refs, { tool: 'report', ref: reportId }],
        });
      }
      const input: RenderInput = {
        issued,
        runs: [{ runId: base.runId, result: base.result }],
        facts: [],
        names,
      };
      const onlyDesign = !executed.surge && executed.sets.length === 0 && !executed.cheaper;
      evidence.push({
        about: 'This design',
        issued,
        runs: input.runs.slice(),
        names,
        options: [],
        docs: [{ optionId: 'design', doc }],
        lead:
          operations.claimIds.length > 0
            ? bandsOf(
                base.result,
                issued.filter((c) => operations.claimIds.includes(c.claimId)),
                names,
              )
            : onlyDesign
              ? renderVerdict(base.result, input, 'design')
              : executed.cheaper
                ? renderLargestCost(base.result, input)
                : executed.surge
                  ? renderFirstLimit(base.result, input)
                  : [],
      });
      if (executed.surge) {
        // Alternatives are judged at the same load, so their decisions already say what the surge does.
        const alone = executed.sets.length === 0;
        evidence.push(await setEvidence(deps, 'u', 'Traffic surge', executed.surge, alone));
      }
      for (const [i, { about, set }] of executed.sets.entries()) {
        evidence.push(await setEvidence(deps, `s${i + 1}`, about, set));
      }
      if (executed.cheaper) evidence.push(executed.cheaper);
    }

    // 4 · An answer from issued claims and bound facts.
    yield stage('answer', 'Writing the answer', 3);
    const catalog = deps.bundles.catalog;
    const claimed = new Set(operations.claimIds);
    const about = new Set([
      ...operations.scaling,
      ...operations.swaps.flatMap((s) =>
        'nodeId' in s
          ? [s.nodeId]
          : (doc?.edges.filter((e) => e.id === s.edgeId) ?? []).map((e) => e.target),
      ),
      ...issued.filter((c) => claimed.has(c.claimId)).map((c) => c.subject),
    ]);
    for (const node of doc?.nodes ?? []) if (mentions(question, node)) about.add(node.id);
    const named = new Set([...claimed, ...about]);
    const request = {
      task: 'advisor_answer' as const,
      traits: job.policy.traits,
      capabilities: job.policy.capabilities.map((c) => c.id),
      domain: job.requirement?.spec.domain ?? ('generic' as const),
      scaleBand: 'M',
    };
    const concept =
      operations.cardIds.length > 0
        ? deps.knowledge.retrieve({
            ...request,
            variants: [],
            dimensions: [],
            cardIds: operations.cardIds,
          })
        : null;
    // The components the question is about, or the whole design when it names none, as they run in every option.
    const site = new Set(doc?.nodes.filter((n) => about.has(n.id)).map((n) => n.variant));
    // What a search changed is what its answer has to explain.
    for (const variant of changed(executed?.cheaper?.docs ?? [])) site.add(variant);
    const variants = [
      ...new Set([
        ...(site.size > 0 ? site : (doc?.nodes.map((n) => n.variant) ?? [])),
        ...operations.swaps.map((s) => (s.target === 'queueWorker' ? 'queue.sqs' : s.target)),
      ]),
    ].sort();
    const design = needsDesign
      ? deps.knowledge.retrieve({
          ...request,
          variants,
          dimensions:
            site.size > 0 ? [...FACT_DIMENSIONS] : ['limits', 'performance', 'reliability'],
          cardIds: [],
        })
      : null;
    const conceptFacts = concept?.facts ?? [];
    const docs = evidence.flatMap((e, i) =>
      e.docs.map((d) => ({ optionId: `${i}:${d.optionId}`, doc: d.doc })),
    );
    const designBindings = bindFacts(design?.facts ?? [], docs, catalog, deps.knowledge.k.cards);
    const bound = new Set(designBindings.map((b) => b.factId));
    const facts = [
      ...conceptFacts,
      ...(design?.facts ?? []).filter(
        (f) => bound.has(f.factId) && !conceptFacts.some((c) => c.factId === f.factId),
      ),
    ].slice(0, MAX_FACTS);
    if (evidence.length === 0 && facts.length === 0) {
      return finish(plain(TEXT.noEvidence), true, { plan });
    }
    let room = MAX_CLAIMS;
    const groups = evidence.map((e) => {
      const offered = relevant(e.issued, named).slice(0, Math.max(room, 0));
      room -= offered.length;
      return {
        about: e.about,
        stated: e.lead.map((s) => (s.kind === 'text' ? s.text : '[figure]')).join(''),
        options: e.options,
        claims: offered,
      };
    });
    const context: GroundingContext = {
      issuedClaims: groups.flatMap((g) => g.claims),
      bindings: [...bindConceptFacts(conceptFacts), ...designBindings],
      requiredDimensions: [],
      allowList: allowList(
        catalog,
        docs.flatMap((d) => d.doc.nodes.map((n) => n.id)),
      ),
    };
    const answer = await beforeWrapUp(
      askGrounded(deps.llm, prompts, budget, {
        task: 'advisor_answer',
        projectId: job.projectId,
        data: answerData(
          question,
          groups,
          doc?.nodes.map(({ id, label }) => ({ id, label })) ?? [],
          facts,
        ),
        manifest: (design ?? concept)?.manifest ?? null,
        context,
      }),
      job.signal,
    );
    const grounded = answer?.grounded ?? null;
    const complete = grounded !== null;
    yield {
      type: 'gate',
      data: {
        gate: 'G7',
        status: !complete ? 'degraded' : (answer?.repairs ?? 0) > 0 ? 'repaired' : 'pass',
        details: complete
          ? []
          : [
              {
                code: answer?.status === 'stopped' ? answer.code : 'E_EXPLANATION',
                message: 'The explanation is unavailable; the calculated results are shown',
              },
            ],
      },
    };
    const from = answer?.origin ?? origin;
    const chosen = [...new Set([...claimed, ...(grounded?.accepted.claimIds ?? [])])];
    let withheld = grounded?.withheld.length ?? 0;
    const parts: RenderedSegment[][] = [];
    const leads = evidence.flatMap((e) => e.lead);
    for (const e of evidence) {
      const input: RenderInput = { issued: e.issued, runs: e.runs, facts: [], names: e.names };
      const own = new Set(e.issued.map((c) => c.claimId));
      const claimIds = unstated(
        chosen.filter((id) => own.has(id)),
        input,
        [...leads, ...parts.flat()],
      );
      const figures = renderAnswer(
        { accepted: { claimIds, prosCons: [], notes: [] }, withheld: [] },
        input,
        from,
      );
      withheld += figures.withheldClaims;
      parts.push(e.lead, figures.segments);
    }
    if (executed?.refused) parts.push(say(TEXT.notRun));
    if (grounded) {
      const notes = renderAnswer(
        { accepted: { ...grounded.accepted, claimIds: [] }, withheld: [] },
        { issued: [], runs: [], facts },
        from,
      );
      withheld += notes.withheldClaims;
      parts.push(notes.segments);
    } else parts.push(say(EXPLANATION_UNAVAILABLE));
    const segments = parts
      .filter((p) => p.length > 0)
      .flatMap((p, i) => (i === 0 ? p : [...say(' '), ...p]));
    return finish({ segments, withheldClaims: withheld, origin: from }, complete, {
      plan,
      toolResults: executed?.refs ?? [],
      ...(operations.suggest && base
        ? {
            suggestedScenarios: suggestions(
              known,
              base.result,
              job.basis ?? { versionId: job.baseVersionId ?? '' },
            ),
          }
        : {}),
    });
  };
