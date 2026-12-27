import {
  type ArchitectureDoc,
  type InputOrigins,
  type Issue,
  type JobContext,
  type KnowledgeContext,
  type NodeSpec,
  type PipelineDeps,
  type PolicyContext,
  type RequirementSpec,
  type RunRef,
  type ValidResult,
} from '@systemcraft/domain';
import { withTrafficShares } from '@systemcraft/knowledge';
import { monthlyCost, savings } from '@systemcraft/optimizer';
import type { coverage } from '@systemcraft/quality';
import { topologyData } from '../context/topology.js';
import { printDsl } from '../context/dsl.js';
import type { PromptLibrary } from '../prompts.js';
import { withClientShares } from '../proposal/clients.js';
import { withFigures } from '../proposal/figures.js';
import { mapProposal } from '../proposal/map.js';
import { asNamed, nameOf } from '../proposal/palette.js';
import { ask, RepairBudget } from './repair.js';
import { clippedTopology, type TopologyInputs } from './topology.js';
import { beforeWrapUp } from './wrap-up.js';

// AIA-11: a draft over its budget is made cheaper where that costs nothing it does. A right design matters more than a
// cheap one, so a change is used only when code finds that nothing the first design provided is lost.
// Code tries its own list of changes. The model can be asked for another structure too, but in the one live run it
// repeated its design, so that round is off: it needs a fourth model call, and a draft is allowed three
// (`modules/jobs/kinds.ts`).

/** Model calls a draft makes without this round. */
const USUAL_CALLS = 3;
/** The longest a design took to come back in a live run, and the explanation after it. */
const NEEDS_MS = 65_000;
/** A smaller saving is not worth another structure. */
const MIN_SAVING = 0.05;
/** Work that must still arrive at a provider, an index or a bucket: a design is not cheaper because less reaches it. */
const KEPT_LOAD = 0.9;
const COSTLIEST = 5;

/** What the checks found out about one design. */
export interface Checked {
  doc: ArchitectureDoc;
  run: RunRef;
  covered: ReturnType<typeof coverage>;
  shortfalls: readonly Issue[];
  /** Best-practice findings of the highest severity. */
  serious: number;
}
export interface Candidate {
  doc: ArchitectureDoc;
  inputOrigins: InputOrigins;
}

/** Parts that carry or speed up requests. Whether one is needed is for the checks to say, so a design may do without. */
const OPTIONAL = new Set(['cdn', 'cache', 'apiGateway', 'dns', 'loadBalancer']);
const SERVICE = new Set(['compute', 'serverless', 'worker']);
const DATABASE = new Set(['rdbms', 'nosql']);
/** Kinds whose load is the work itself. */
const WORK = new Set(['external', 'email', 'search', 'objectStorage']);

/** What a component is for: services may run on anything, and so may a database as long as the rules hold. */
function kindOf(node: NodeSpec): string {
  const family = nameOf(node).split('.')[0] ?? node.type;
  return SERVICE.has(family) ? 'service' : DATABASE.has(family) ? 'database' : family;
}

const costOf = ({ run }: Pick<Checked, 'run'>): number | null =>
  run.result.cost.status === 'AVAILABLE' ? run.result.cost.totalMicroUsd : null;

const overBudget = (result: ValidResult): boolean =>
  result.verdict.checks.some((c) => c.check === 'budget' && c.status === 'FAIL');

/** Requests a second that reach every component of a kind, by what it is called. */
function workOf({ doc, run }: Pick<Checked, 'doc' | 'run'>): Map<string, number> {
  const out = new Map<string, number>();
  for (const node of doc.nodes) {
    if (!WORK.has(kindOf(node))) continue;
    const load = run.result.regimes.baseline.nodes[node.id]?.offered;
    const name = nameOf(node);
    out.set(name, (out.get(name) ?? 0) + (load ? load.readRps + load.writeRps : 0));
  }
  return out;
}

/** What the second design gives up, or null when it provides everything the first one does. */
export function lost(
  before: Checked,
  after: Checked,
  /** Kinds and features nobody asked for: a design may do without them. */
  unasked: ReadonlySet<string> = new Set(),
): string | null {
  if (after.shortfalls.length > 0) return 'a must-have is missing';
  const provided = (c: Checked) =>
    new Set(
      c.covered.capabilities
        .filter((x) => x.status !== 'gap' && !unasked.has(x.id))
        .map((x) => x.id),
    );
  const still = provided(after);
  if ([...provided(before)].some((id) => !still.has(id))) return 'a feature is missing';
  const broken = (c: Checked) =>
    new Set((c.covered.rules ?? []).filter((r) => r.status === 'violated').map((r) => r.ruleId));
  const known = broken(before);
  if ([...broken(after)].some((id) => !known.has(id))) return 'a rule is broken';

  const kinds = new Set(after.doc.nodes.map(kindOf));
  for (const kind of new Set(before.doc.nodes.map(kindOf)))
    if (!OPTIONAL.has(kind) && !unasked.has(kind) && !kinds.has(kind)) return `the ${kind} is gone`;
  const standIns = ({ doc }: Checked, name: string) =>
    doc.nodes.filter((n) => n.standsFor !== undefined && nameOf(n) === name).length;
  for (const name of new Set(before.doc.nodes.map(nameOf)))
    if (standIns(after, name) < standIns(before, name)) return `one ${name} is gone`;
  const work = workOf(after);
  for (const [name, load] of workOf(before))
    if ((work.get(name) ?? -1) < load * KEPT_LOAD) return `less work reaches ${name}`;

  // By how much each target is missed; an unstable latency has no figure and counts as endless.
  const failed = ({ run }: Checked) =>
    new Map(
      run.result.verdict.checks.flatMap((c) =>
        c.check !== 'budget' && c.status !== 'PASS'
          ? [
              [
                `${c.check}:${'regime' in c ? c.regime : ''}`,
                'actual' in c && typeof c.actual === 'number' ? c.actual : Infinity,
              ] as const,
            ]
          : [],
      ),
    );
  const misses = failed(before);
  for (const [check, actual] of failed(after)) {
    const was = misses.get(check);
    if (was === undefined) return 'a target is newly missed';
    if (actual > was) return 'a target is missed by more';
  }
  return after.serious > before.serious ? 'a serious weakness is new' : null;
}

const saves = (before: Checked, after: Checked, share: number): boolean => {
  const [old, now] = [costOf(before), costOf(after)];
  return old !== null && now !== null && now <= old * (1 - share);
};

/** Whether this draft gets a second look: over budget, otherwise right, and with a call and the time left for it. */
export const worthARound = (
  checked: Checked,
  job: Timed & Pick<JobContext, 'remaining'>,
): boolean => job.remaining.llmCalls > USUAL_CALLS && tooDear(checked) && timeFor(job, NEEDS_MS);

type Timed = Pick<JobContext, 'attemptDeadline' | 'signal'>;
const timeFor = (job: Timed, ms: number): boolean =>
  !job.signal.aborted && Date.now() + ms < Date.parse(job.attemptDeadline);

/** Over budget and otherwise right. A design that still misses a must-have is not made cheaper. */
export const tooDear = (checked: Checked): boolean =>
  checked.shortfalls.length === 0 && costOf(checked) !== null && overBudget(checked.run.result);

/** What the model is told about the first design. The figures are the engine's; the model is not to repeat them. */
function costData({ doc, run }: Checked) {
  const { cost } = run.result;
  const byNode = cost.status === 'AVAILABLE' ? Object.entries(cost.byNode) : [];
  const total = byNode.reduce((sum, [, usd]) => sum + usd, 0);
  return {
    design: printDsl(asNamed(doc)),
    costliest: byNode
      .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))
      .slice(0, COSTLIEST)
      .map(([id, usd]) => ({ id, percentOfCost: total > 0 ? Math.round((usd / total) * 100) : 0 })),
    keep: [...new Set(doc.nodes.filter((n) => !OPTIONAL.has(kindOf(n))).map(nameOf))].sort(),
  };
}

/** One call for a cheaper structure. Any problem with the answer leaves the first design as it is. */
export async function cheaperDesign<C extends Checked>(
  first: C,
  job: Pick<JobContext, 'projectId' | 'signal'>,
  deps: Pick<PipelineDeps, 'llm' | 'bundles' | 'engine'>,
  prompts: PromptLibrary,
  requirement: Pick<RequirementSpec, 'domain' | 'summary' | 'unmapped'>,
  policy: Pick<PolicyContext, 'capabilities' | 'traits'>,
  retrieved: KnowledgeContext,
  inputs: TopologyInputs,
  assess: (doc: ArchitectureDoc) => Promise<C | null>,
): Promise<{ graph: Candidate; checked: C } | null> {
  const { catalog } = deps.bundles;
  const capabilities = policy.capabilities.map((c) => c.id);
  const asking = ask(deps.llm, prompts, new RepairBudget(0), {
    task: 'topology',
    schema: clippedTopology,
    projectId: job.projectId,
    data: {
      ...topologyData(requirement, policy, retrieved, inputs, catalog),
      cheaper: costData(first),
    },
    manifest: retrieved.manifest,
    check: (proposal) => Promise.resolve({ ok: true as const, value: proposal }),
  });
  const answer = await beforeWrapUp(asking, job.signal);
  if (answer?.status !== 'ok') return null;
  const mapped = mapProposal(answer.value, { ...inputs, capabilities, catalog, retrieved });
  if (mapped.status !== 'ok') return null;
  const { doc, inputOrigins } = withFigures(
    withClientShares(
      withTrafficShares(mapped, { domain: requirement.domain, capabilities }, mapped.uses, {
        shares: [],
        purposes: {},
        messagesAreTheWork: inputs.figures?.messagesAreTheWork === true,
      }),
      inputs.figures?.people,
    ),
    inputs.figures,
    catalog,
  );
  if ((await deps.engine.validate(doc)).some((i) => i.severity === 'error')) return null;
  const checked = await assess(doc);
  if (!checked || lost(first, checked) !== null || !saves(first, checked, MIN_SAVING)) return null;
  return { graph: { doc, inputOrigins }, checked };
}

/** Changes made one after another, and checked designs per step. Counts, not seconds, so a draft always ends the same. */
const MAX_STEPS = 4;
const MAX_CHECKED = 4;
/** A step worth less than this is noise. */
const MIN_STEP = 0.01;
/** Sizing a dozen variants, and the explanation after it. */
const STEP_MS = 30_000;

/**
 * Tries the changes code knows, cheapest result first, and keeps one a step while nothing the first design provides is
 * lost. No model is asked. Each candidate is sized like any draft; only the ones worth keeping get a stored run.
 */
export async function savedDesign<C extends Checked>(
  first: C,
  job: Timed,
  deps: Pick<PipelineDeps, 'optimizer' | 'bundles'>,
  policy: PolicyContext,
  assess: (doc: ArchitectureDoc) => Promise<C | null>,
  /** Kinds and features the requirement gives no reason for. */
  unasked: ReadonlySet<string> = new Set(),
): Promise<{ checked: C; changes: string[] } | null> {
  const { bundles } = deps;
  let current = first;
  const changes: string[] = [];
  while (changes.length < MAX_STEPS && overBudget(current.run.result) && timeFor(job, STEP_MS)) {
    const { doc } = current;
    const sized = await Promise.all(
      savings(doc, policy, bundles, unasked).map(async ({ change, doc: next }) => {
        const { asBuilt } = await deps.optimizer.sizeAll(
          { doc: next },
          {
            regimes: [],
            feasibilityMode: next.constraints.feasibilityMode,
            enforceBudget: true,
            locks: [],
          },
          policy,
        );
        return { change, doc: next, cost: monthlyCost(asBuilt.input.doc, bundles) };
      }),
    );
    const best = sized
      .flatMap((s) => (s.cost === null ? [] : [{ ...s, cost: s.cost }]))
      .sort((a, b) => a.cost - b.cost || (a.change < b.change ? -1 : 1))
      .filter((s) => s.cost <= (costOf(current) ?? 0) * (1 - MIN_STEP))
      .slice(0, MAX_CHECKED);
    let kept: { checked: C; change: string } | null = null;
    for (const { change, doc: next } of best) {
      const checked = await assess(next);
      // What an earlier step repaired must stay repaired, so a step is held against both designs.
      const keeps = (than: C) => checked !== null && lost(than, checked, unasked) === null;
      if (checked && keeps(first) && keeps(current) && saves(current, checked, MIN_STEP)) {
        kept = { checked, change };
        break;
      }
    }
    if (!kept) break;
    current = kept.checked;
    changes.push(kept.change);
  }
  return changes.length > 0 ? { checked: current, changes } : null;
}
