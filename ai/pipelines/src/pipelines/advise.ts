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
import { designGraph, FACT_DIMENSIONS, knowledgeSubset } from '@systemcraft/knowledge';
import { allowList, checklist } from '@systemcraft/quality';
import { describeComponents, describeDesign, technologyOf } from '../claims/describe.js';
import { type Posture, postureOf, TOPIC_DIMENSIONS, TOPIC_LABEL } from '../claims/posture.js';
import { layOut, MISSED, noteLists, sections } from '../claims/layout.js';
import { bindConceptFacts, bindFacts, changedVariants } from '../claims/bindings.js';
import { claimCatalog } from '../claims/catalog.js';
import {
  EXPLANATION_UNAVAILABLE,
  renderDecision,
  renderFirstLimit,
  renderBusyKeys,
  renderLargestCost,
  renderMissed,
  renderOverloaded,
  renderVerdict,
} from '../claims/decision.js';
import { changesInFull, smallestPart } from '../claims/changes.js';
import { type ClaimRun, issueClaims } from '../claims/issue.js';
import { behindOf, slowCause, stateOf } from '../claims/state.js';
import { renderAnswer, renderCited, type RenderInput, unstated } from '../claims/render.js';
import { answerData, planData } from '../context/advise.js';
import { reviewFacts } from '../context/review.js';
import type { PromptLibrary } from '../prompts.js';
import { groundedInTime } from './grounded.js';
import { checkPlan, type Operations, planInputs, type PlanInputs } from './plan.js';
import { ask, RepairBudget } from './repair.js';
import { explainSet } from './report.js';
import { unavailable } from './outcomes.js';
import { namesOf } from '../proposal/palette.js';

// AIA-08 (module 11 §2.10, A§10.6): a question becomes a checked, read-only plan, the plan becomes stored evidence, and
// the answer is written from that evidence. The model never sees a value, runs a failure test or changes a design.

const STEPS = 3;
/** Claims offered for an answer, and facts behind it: what a 1,500-token answer can use, with room to choose. */
const MAX_CLAIMS = 60;
const MAX_FACTS = 120;

const TEXT = {
  outOfScope:
    'I have no checked information that answers this, so I have not guessed. I can describe this design, review its security or reliability, explain its results, test changes, and explain how its parts work.',
  noDesign:
    'This question needs a saved design without errors. Save or fix the design, then ask again. Questions about concepts work without one.',
  noPlan:
    'I could not turn this question into safe steps, so nothing was run. Name the component and what you want to know, for example whether a larger database would help.',
  noEvidence: 'The reviewed knowledge cards do not answer this question.',
  notRun:
    'One of the steps could not be calculated for this design, so it is missing from this answer.',
};

/** Offered with a refusal: questions every valid design can answer. Simulated AI has a fixture for each. */
const TRY_INSTEAD = [
  'What components does this design use?',
  'Is this design secure?',
  'What happens at 3× traffic?',
];
/** Words that make a question worth a second look before it is refused. */
const ABOUT_A_DESIGN =
  /\b(?:architect\w*|design\w*|system|components?|databases?|dbs?|caches?|queues?|servers?|services?|apis?|gateways?|load ?balancers?|storage|tech(?:nology|nologies| ?stack)?|secur\w*|insecure|vulnerab\w*|encrypt\w*|reliab\w*|availab\w*|resilien\w*|fail\w*|crash\w*|outage|tenants?|isolat\w*|backups?|data ?loss|lose data|monitor\w*|observab\w*|bottlenecks?|scal\w+|traffic|latency|costs?|expensive|cheaper|budget|weak\w*|wrong|risks?|improve\w*)\b/i;

/** A question about the targets themselves: its answer starts with the verdict, whichever figures the plan picked. */
const ABOUT_TARGETS =
  /\b(?:targets?|goals?|requirements?|feasib\w*|verdict|rules?|meets?|meeting|good enough|fit for)\b/i;

/** A question about a change is answered by the change, also when it says what the change has to meet. */
const ABOUT_A_CHANGE =
  /\b(?:changes?|would|if|fix(?:es)?|cheaper|cheapest|smallest|how (?:do|can|could|should))\b/i;
const asksTargets = (question: string): boolean =>
  ABOUT_TARGETS.test(question) && !ABOUT_A_CHANGE.test(question);

/** "Why is it too slow?" is answered with what takes the time. */
const ASKS_WHY_SLOW =
  /\bwhy\b[^?]*\b(?:slow\w*|latency|long|late|respon\w+)\b|\bwhat\b[^?]*\b(?:slows?|slowing|takes? (?:so |the |most )*(?:long|time))\b/i;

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

/** The verdict on a design, with every check it fails and the parts behind them. */
const targetsVerdict = (result: ClaimRun['result'], input: RenderInput): RenderedSegment[] => {
  const overloaded = renderOverloaded(result, input);
  return [
    ...renderVerdict(result, input, 'design'),
    ...(overloaded.length > 0 ? [...say(' '), ...overloaded] : []),
  ];
};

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
    // The checked next step is labelled with its move's ID; the decision says what it does.
    set.options.map((o) => (o.kind === 'next_action' ? { ...o, label: 'The next step' } : o)),
    { scenarioSetId: set.scenarioSetId, deltas: set.comparison.deltas },
    (input) => (decision ? [...renderDecision(set, input), ...blockers(set)] : []),
  );

/** The state behind each figure the question asks about, in the words and colours of the canvas. */
function bandsOf(
  doc: ArchitectureDoc,
  result: ClaimRun['result'],
  asked: readonly IssuedClaim[],
  names: Readonly<Record<string, string>>,
): RenderedSegment[] {
  const seen = new Set<string>();
  const parts = asked.flatMap(({ subject, regime }) => {
    const at = regime === 'peak' ? 'peak' : 'baseline';
    // A question about what waits in a queue or stream is about whoever does not take it fast enough.
    const workers = doc.edges
      .filter((e) => e.source === subject && behindOf(doc, result, e.target)?.bufferId === subject)
      .map((e) => e.target);
    return [subject, ...workers].flatMap((id) => {
      if (seen.has(id)) return [];
      seen.add(id);
      return stateOf(doc, result, id, at, names) || [];
    });
  });
  return parts.length > 0 ? say(parts.join(' ')) : [];
}

/** The figures that say how far the asked parts are behind: what waits for them, and for how long. */
const backlogClaims = (
  doc: ArchitectureDoc,
  result: ClaimRun['result'],
  issued: readonly IssuedClaim[],
  asked: readonly string[],
): string[] => {
  const buffers = new Set(
    issued
      .filter((c) => asked.includes(c.claimId))
      .flatMap((c) => behindOf(doc, result, c.subject)?.bufferId ?? [c.subject]),
  );
  return issued
    .filter((c) => buffers.has(c.subject) && (c.metric === 'backlog' || c.metric === 'longestWait'))
    .map((c) => c.claimId);
};

/** The verdict, then the state of the parts the plan asked about, and their bill where the verdict has not stated it. */
function targetsLead(
  doc: ArchitectureDoc,
  result: ClaimRun['result'],
  input: RenderInput,
  asked: readonly string[],
  names: Readonly<Record<string, string>>,
): RenderedSegment[] {
  const verdict = targetsVerdict(result, input);
  const claims = input.issued.filter((c) => asked.includes(c.claimId));
  const bands = bandsOf(doc, result, claims, names);
  return [...verdict, ...(bands.length > 0 ? [...say(' '), ...bands] : [])];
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
  const { result, summary } = await stream.done;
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
  // Without what to change, a cheaper figure is of no use to anybody.
  const { branchId } = summary.winner?.position ??
    summary.continuation?.incumbent?.position ?? { branchId: null };
  const to =
    found && found !== baseline.runId && branchId !== null
      ? { branchId, doc: (await deps.engine.getRun(found)).input.doc }
      : null;
  const changes = to ? changesInFull(deps, baseline.doc, scope, to.branchId, to.doc) : '';
  const part = to && (await smallestPart(deps, baseline.doc, scope, to.branchId, to.doc));
  const enough = part
    ? ` The smallest part of it that is enough: ${part.changes}, and keep every size.`
    : '';
  const would = changes === '' ? '' : ` It would ${changes}.`;
  const conclusion = {
    OPTIMAL: less
      ? `The search found a design that meets every target and costs less than this one.${would}${enough} It is the cheapest one among the changes it covers.`
      : 'No covered change gives a design that meets every target and costs less than this one.',
    INFEASIBLE: 'No design among the changes the search covers meets every target.',
    INCOMPLETE: found
      ? `The search stopped early. The best design it had checked by then meets every target, but it may not be the cheapest.${would}${enough}`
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
      ...(part
        ? [{ optionId: 'smallest', label: 'Only the smallest part', runId: part.runId }]
        : []),
    ],
    undefined,
    (input) => {
      const costs = input.issued.filter(
        (c) => c.subject === 'design' && c.metric === 'monthlyCost',
      );
      const accepted = { claimIds: costs.map((c) => c.claimId), prosCons: [], notes: [] };
      const busy = renderBusyKeys(baseResult, { ...input, names: baseline.names });
      return [
        ...say(`${conclusion} `),
        ...(busy.length > 0 ? [...busy, ...say(' ')] : []),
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

/** The design's components as the answer's model sees them: the name on the canvas, and what it is. */
const componentsOf = (doc: ArchitectureDoc, bundles: PipelineDeps['bundles']) =>
  designGraph(doc, bundles)
    .list()
    .map((n) => ({ id: n.id, label: n.spec.label, technology: technologyOf(n) }));

const bullets = (title: string, items: readonly RenderedSegment[][]): RenderedSegment[] =>
  items.length === 0
    ? []
    : [...say(`\n${title}`), ...items.flatMap((item) => [...say('\n• '), ...item])];

/** What the design shows about each topic, in one order: in place, to check, found by the AI review, not shown. */
function renderPosture(posture: readonly Posture[]): RenderedSegment[] {
  const [only] = posture;
  if (posture.length === 1 && only?.notApplicable) return say(only.notApplicable);
  // One point can belong to two topics; it is counted once.
  const open =
    new Set(posture.flatMap((p) => p.toCheck)).size +
    posture.reduce((n, p) => n + p.reviewed.length, 0);
  const about = posture.map((p) => TOPIC_LABEL[p.topic].toLowerCase()).join(', ');
  const seen = posture.some((p) => p.inPlace.length > 0);
  const opening =
    open === 0 && !seen
      ? `The design does not show enough to judge ${about}.`
      : open === 0
        ? `The checks found no problem with ${about}, but a diagram cannot prove it.`
        : `Not confirmed: there ${open === 1 ? 'is one point' : `are ${open} points`} to check about ${about}.`;
  return [
    ...say(opening),
    ...posture.flatMap((p) => [
      ...(posture.length > 1 ? say(`\n\n${TOPIC_LABEL[p.topic]}`) : say('\n')),
      ...bullets('In place:', p.inPlace.map(say)),
      ...bullets('To check:', p.toCheck.map(say)),
      ...bullets(
        'Found by the AI review:',
        p.reviewed.map(({ message }) =>
          typeof message === 'string' ? say(message) : [...message.segments],
        ),
      ),
      ...say(`\nNot shown in the design: ${p.notShown}.`),
    ]),
  ];
}

const MAX_REVIEW_FACTS = 60;
/** From this many topics on, the question is about the design as a whole. */
const WHOLE_REVIEW = 4;

/** AIA-12: a design question answered from the rule checks and the last AI review, explained with cited facts. */
async function reviewAnswer(
  ctx: {
    job: Parameters<Pipeline>[0];
    deps: PipelineDeps;
    prompts: PromptLibrary;
    budget: RepairBudget;
    question: string;
    operations: Operations;
    doc: ArchitectureDoc;
    origin: RenderedAnswer['origin'];
  },
  run: ClaimRun,
  versionId: string,
) {
  const { job, deps, prompts, budget, question, operations, doc, origin } = ctx;
  const { bundles } = deps;
  const { k } = deps.knowledge;
  const { policy } = job;
  const { topics } = operations;
  const subset = knowledgeSubset(k);
  const reviewed = await deps.store.reviewOf(versionId);
  const posture = postureOf(
    topics,
    doc,
    run.result,
    policy,
    bundles,
    subset.checklist,
    checklist(doc, run.result, policy, subset, bundles),
    reviewed ?? [],
  );
  const onTargets = asksTargets(question);
  const lead = [
    // A review of everything is long enough without a description of its parts.
    ...(operations.describe.length > 0 && topics.length < WHOLE_REVIEW
      ? say(`${describeComponents(doc, operations.describe, bundles)}\n\n`)
      : []),
    // "What is wrong with this design?" is about its targets too.
    ...(topics.length >= WHOLE_REVIEW || onTargets
      ? [
          ...targetsVerdict(run.result, {
            issued: issueClaims([run]),
            runs: [run],
            facts: [],
            names: labels(doc),
          }),
          ...say('\n\n'),
        ]
      : []),
    ...renderPosture(posture),
  ];

  const about = new Set(topics.flatMap((t) => TOPIC_DIMENSIONS[t]));
  const retrieved = deps.knowledge.retrieve({
    task: 'advisor_answer',
    traits: policy.traits,
    capabilities: policy.capabilities.map((c) => c.id),
    domain: job.requirement?.spec.domain ?? 'generic',
    scaleBand: 'M',
    variants: [...new Set(doc.nodes.flatMap(namesOf))].sort(),
    dimensions: [...about],
    cardIds: [],
  });
  const bindings = bindFacts(
    retrieved.facts,
    [{ optionId: 'design', doc }],
    bundles.catalog,
    k.cards,
  );
  const bound = new Set(bindings.map((b) => b.factId));
  const facts = reviewFacts(
    retrieved.facts.filter((f) => bound.has(f.factId)),
    about,
    MAX_REVIEW_FACTS,
  );
  const answer =
    facts.length === 0
      ? null
      : await groundedInTime(job.signal, deps.llm, prompts, budget, {
          task: 'advisor_answer',
          projectId: job.projectId,
          data: answerData(
            question,
            [
              {
                about: 'What the design shows',
                stated: lead
                  .map((s) =>
                    s.kind === 'text' ? s.text : s.kind === 'citation' ? '' : '[figure]',
                  )
                  .join(''),
                options: [],
                claims: [],
              },
            ],
            componentsOf(doc, bundles),
            facts,
          ),
          manifest: retrieved.manifest,
          context: {
            issuedClaims: [],
            bindings,
            requiredDimensions: [],
            allowList: allowList(
              bundles.catalog,
              doc.nodes.map((n) => n.id),
            ),
          },
        });
  const grounded = answer?.grounded ?? null;
  const from = answer?.origin ?? origin;
  // About the design as a whole there is no single result to open with, so the direct answer of the notes comes first.
  const all = grounded?.accepted.notes ?? [];
  const opening =
    topics.length >= WHOLE_REVIEW && !onTargets && all[0] ? (renderCited(all[0], facts) ?? []) : [];
  const notes = noteLists(opening.length > 0 ? all.slice(1) : all, facts, {
    explain: 'What this means',
    consider: 'Worth considering',
  });
  // With nothing to cite, the checks are the whole answer.
  const complete = facts.length === 0 || grounded !== null;
  return {
    complete,
    gate: {
      type: 'gate',
      data: {
        gate: 'G7',
        status: !complete ? 'degraded' : (answer?.repairs ?? 0) > 0 ? 'repaired' : 'pass',
        details: complete
          ? []
          : [
              {
                code: answer?.status === 'stopped' ? answer.code : 'E_EXPLANATION',
                message: 'The explanation is unavailable; the checked results are shown',
              },
            ],
      },
    } satisfies PipelineEvent,
    answer: {
      segments: sections([
        opening,
        lead,
        notes.segments,
        complete ? [] : say(EXPLANATION_UNAVAILABLE),
      ]),
      withheldClaims: (grounded?.withheld.length ?? 0) + notes.dropped,
      origin: from,
    } satisfies RenderedAnswer,
    actions: [
      ...(reviewed === null ? ['run_review' as const] : []),
      ...(topics.includes('reliability') ? ['failure_tests' as const] : []),
    ],
  };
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
    // A refusal of a question that looks answerable is asked once more; a second one stands (AIA-12).
    let refused: AdvisorPlan | null = null;
    const answerable =
      ABOUT_A_DESIGN.test(question) || (doc?.nodes.some((n) => mentions(question, n)) ?? false);
    const planned = await ask(deps.llm, prompts, budget, {
      task: 'advisor_plan',
      schema: advisorPlanSchema,
      projectId: job.projectId,
      data: planData(question, doc, known, job.history ?? []),
      manifest: null,
      check: (plan) => {
        const checked = checkPlan(plan, known);
        if (checked.ok && plan.intent === 'out_of_scope' && answerable && refused === null) {
          refused = plan;
          return {
            ok: false,
            issues: [
              {
                code: 'maybe_in_scope',
                severity: 'error',
                ruleId: 'plan',
                message: 'The question looks answerable',
                field: '/intent',
                hint: 'describe_design, review_design, explain_metric, what_if, compare_options, recommend_fix, concept; out_of_scope only when none can answer it',
              },
            ],
          };
        }
        return checked.ok ? { ok: true, value: { plan, ...checked } } : checked;
      },
    });
    const { origin } = planned;
    const plain = (text: string): RenderedAnswer => ({
      segments: say(text),
      withheldClaims: 0,
      origin,
    });
    const refuse = (plan: AdvisorPlan) =>
      finish(plain(TEXT.outOfScope), true, {
        plan,
        ...(doc ? { suggestedQuestions: TRY_INSTEAD } : {}),
      });
    // The second look failed or gave nothing usable: the first answer stands.
    if (planned.status !== 'ok' && refused !== null) return refuse(refused);
    if (planned.status === 'stopped') {
      return unavailable(planned, 'Understanding the question');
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
      return refuse(plan);
    }
    if (needsDesign && (!baseline || !base || !doc || job.baseVersionId === null)) {
      return finish(plain(TEXT.noDesign), true, { plan });
    }

    // Read from the design itself: no second model call, so no name or setting can be made up.
    if (plan.intent === 'describe_design' && base && doc) {
      const asked = operations.claimIds;
      const figures = renderAnswer(
        { accepted: { claimIds: asked, prosCons: [], notes: [] }, withheld: [] },
        {
          issued,
          runs: [{ runId: base.runId, result: base.result }],
          facts: [],
          names: labels(doc),
        },
        origin,
      );
      // "Does it meet its targets?" is answered with the verdict, also when the plan only wanted to describe the design.
      if (asksTargets(question)) {
        const verdict = targetsVerdict(base.result, {
          issued,
          runs: [{ runId: base.runId, result: base.result }],
          facts: [],
          names: labels(doc),
        });
        return finish({ segments: verdict, withheldClaims: 0, origin }, true, { plan });
      }
      const text = [
        ...(operations.whole ? [describeDesign(doc, deps.bundles)] : []),
        ...(operations.describe.length > 0
          ? [describeComponents(doc, operations.describe, deps.bundles)]
          : []),
      ].join('\n\n');
      return finish(
        {
          segments: [...say(text), ...(asked.length > 0 ? [...say(' '), ...figures.segments] : [])],
          withheldClaims: figures.withheldClaims,
          origin,
        },
        true,
        { plan },
      );
    }

    /** What the design costs in all, or its budget, when the plan asks about it. */
    const costClaims = issued.filter(
      (c) =>
        c.subject === 'design' && c.unit === 'microUSD' && operations.claimIds.includes(c.claimId),
    );

    // 3 · Stored results only.
    yield stage('run', 'Calculating', 2);
    if (plan.intent === 'review_design' && base && doc && job.baseVersionId !== null) {
      const review = await reviewAnswer(
        { job, deps, prompts, budget, question, operations, doc, origin },
        { runId: base.runId, result: base.result },
        job.baseVersionId,
      );
      yield stage('answer', 'Writing the answer', 3);
      yield review.gate;
      return finish(review.answer, review.complete, {
        plan,
        suggestedActions: review.actions,
      });
    }
    const evidence: Evidence[] = [];
    const onTargets = asksTargets(question);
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
        // The comparison is about the options; whether the design itself meets its targets is said before it.
        const narrative = onTargets
          ? {
              ...told.narrative,
              segments: sections([
                targetsVerdict(base.result, {
                  issued,
                  runs: [{ runId: base.runId, result: base.result }],
                  facts: [],
                  names,
                }),
                told.narrative.segments,
              ]),
            }
          : told.narrative;
        return finish(narrative, told.complete, {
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
      const slow = ASKS_WHY_SLOW.test(question) ? slowCause(doc, base.result) : '';
      const onlyDesign = !executed.surge && executed.sets.length === 0 && !executed.cheaper;
      evidence.push({
        about: 'This design',
        issued,
        runs: input.runs.slice(),
        names,
        options: [],
        docs: [{ optionId: 'design', doc }],
        lead: slow
          ? say(slow)
          : onTargets
            ? targetsLead(doc, base.result, input, operations.claimIds, names)
            : operations.claimIds.length > 0
              ? [
                  ...bandsOf(
                    doc,
                    base.result,
                    issued.filter((c) => operations.claimIds.includes(c.claimId)),
                    names,
                  ),
                  // The bill comes with what makes it up: its total first, then its largest part.
                  ...(costClaims.length > 0
                    ? [
                        ...renderAnswer(
                          {
                            accepted: {
                              claimIds: costClaims.map((c) => c.claimId),
                              prosCons: [],
                              notes: [],
                            },
                            withheld: [],
                          },
                          input,
                          origin,
                        ).segments,
                        ...say(' '),
                        ...renderLargestCost(base.result, input),
                      ]
                    : []),
                ]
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
    // Why a design costs what it does is mostly why its largest part does.
    if (costClaims.length > 0 && base?.result.cost.status === 'AVAILABLE') {
      const [largest] = Object.entries(base.result.cost.byNode).sort(([, a], [, b]) => b - a);
      if (largest) about.add(largest[0]);
    }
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
    const site = new Set(doc?.nodes.filter((n) => about.has(n.id)).flatMap(namesOf));
    // What a search changed is what its answer has to explain.
    for (const variant of changedVariants((executed?.cheaper?.docs ?? []).map((d) => d.doc)))
      site.add(variant);
    const variants = [
      ...new Set([
        ...(site.size > 0 ? site : (doc?.nodes.flatMap(namesOf) ?? [])),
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
    /** The failed checks of the design as it is that `before` does not state. */
    const missedAfter = (before: readonly RenderedSegment[]) =>
      base && doc && evidence.length > 0
        ? renderMissed(
            base.result,
            {
              issued,
              runs: [{ runId: base.runId, result: base.result }],
              facts: [],
              names: labels(doc),
            },
            before,
          )
        : [];
    // Counts of the design are left out: the model may not write a number, and repeats the ones it reads.
    const told = (segments: readonly RenderedSegment[]) =>
      segments
        .map((s) => (s.kind === 'text' ? s.text.replace(/\b\d+ × /g, '') : '[figure]'))
        .join('');
    // The model is told what the answer lists by itself, so it cannot say the opposite.
    const unsaid = told(missedAfter(evidence.flatMap((e) => e.lead)));
    const groups = evidence.map((e, i) => {
      const offered = relevant(e.issued, named).slice(0, Math.max(room, 0));
      room -= offered.length;
      return {
        about: e.about,
        stated: `${told(e.lead)}${i === 0 && unsaid !== '' ? ` ${MISSED}: ${unsaid}` : ''}`.trim(),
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
    const answer = await groundedInTime(job.signal, deps.llm, prompts, budget, {
      task: 'advisor_answer',
      projectId: job.projectId,
      data: answerData(question, groups, doc ? componentsOf(doc, deps.bundles) : [], facts),
      manifest: (design ?? concept)?.manifest ?? null,
      context,
    });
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
    const waiting = base && doc ? backlogClaims(doc, base.result, issued, [...claimed]) : [];
    const chosen = [...new Set([...claimed, ...waiting, ...(grounded?.accepted.claimIds ?? [])])];
    let withheld = grounded?.withheld.length ?? 0;
    // A verdict nobody asked for is context, not the answer; everything else code says is what it decided.
    const general =
      !onTargets &&
      operations.claimIds.length === 0 &&
      !executed?.surge &&
      !executed?.cheaper &&
      (executed?.sets.length ?? 0) === 0;
    // A search answers with what it found; the design it started from comes after it.
    const ordered = executed?.cheaper && !onTargets ? [...evidence].reverse() : evidence;
    const spaced = (parts: readonly RenderedSegment[][]) =>
      parts.filter((p) => p.length > 0).flatMap((p, i) => (i === 0 ? p : [...say(' '), ...p]));
    const leads = spaced(ordered.map((e) => e.lead));
    const figures: RenderedSegment[][] = [];
    for (const e of ordered) {
      const input: RenderInput = { issued: e.issued, runs: e.runs, facts: [], names: e.names };
      const own = new Set(e.issued.map((c) => c.claimId));
      const claimIds = unstated(
        chosen.filter((id) => own.has(id)),
        input,
        [...leads, ...figures.flat()],
      );
      const shown = renderAnswer(
        { accepted: { claimIds, prosCons: [], notes: [] }, withheld: [] },
        input,
        from,
      );
      withheld += shown.withheldClaims;
      figures.push(shown.segments);
    }
    const laidOut = layOut({
      missed: missedAfter([...leads, ...figures.flat()]),
      decided: general ? [] : leads,
      context: general ? leads : [],
      figures: spaced(figures),
      notes: grounded?.accepted.notes ?? [],
      facts,
    });
    withheld += laidOut.dropped;
    const segments = sections([
      laidOut.segments,
      executed?.refused ? say(TEXT.notRun) : [],
      grounded ? [] : say(EXPLANATION_UNAVAILABLE),
    ]);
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
