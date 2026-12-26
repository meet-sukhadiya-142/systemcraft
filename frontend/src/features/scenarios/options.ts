import {
  type ArchitectureDoc,
  type EdgeSpec,
  isOutside,
  type NodeSpec,
  type OptionRef,
  type ScenarioOption,
  type ScenarioSet,
  standInOf,
  type SwapTarget,
} from '@systemcraft/domain';
import { create } from 'zustand';
import { api } from '@/shared/api/client';
import { basisAt, type ScenarioLoad, sameLoad } from './load';
import { type EditorPort, useScenarios } from './store';

// Scale, swap and compare (SCN-10, SCN-11): one stored set at a time, always at the load the user is viewing.

export type SwapSite = { nodeId: string } | { edgeId: string };
export type Subject =
  | { kind: 'scaling'; nodeId: string }
  | { kind: 'swap'; site: SwapSite; target: SwapTarget | null }
  | { kind: 'compare' };

export interface Picked {
  ref: OptionRef;
  label: string;
}
export const MAX_OPTIONS = 4;

interface OptionsState {
  subject: Subject | null;
  /** `idle` means the subject has not been computed yet. */
  status: 'idle' | 'running' | 'ready' | 'error';
  set: ScenarioSet | null;
  error: string | null;
  picked: Picked[];
}

const FRESH = { status: 'idle', set: null, error: null } as const;

export const useOptions = create<OptionsState>(() => ({ subject: null, ...FRESH, picked: [] }));

let latest = 0;

export function openOptions(subject: Subject | null) {
  latest += 1;
  useOptions.setState({ subject, ...FRESH });
}
export function resetOptions() {
  openOptions(null);
  useOptions.setState({ picked: [] });
}
export const openScaling = (nodeId: string) => openOptions({ kind: 'scaling', nodeId });
/** Without a target the dialog offers the menu for that place in the design. */
export const openSwap = (site: SwapSite, target: SwapTarget | null = null) =>
  openOptions({ kind: 'swap', site, target });
export const openCompare = () => openOptions({ kind: 'compare' });

const keyOf = (ref: OptionRef) =>
  ref.kind === 'version' ? ref.versionId : `${ref.scenarioSetId} ${ref.optionId}`;
export const isPicked = (picked: readonly Picked[], ref: OptionRef) =>
  picked.some((p) => keyOf(p.ref) === keyOf(ref));

/** A set's own starting point is its saved version, so two sets share one "as built" column. */
export const refOf = (set: ScenarioSet, option: ScenarioOption): OptionRef =>
  option.kind === 'baseline'
    ? { kind: 'version', versionId: set.versionId }
    : { kind: 'scenario_option', scenarioSetId: set.scenarioSetId, optionId: option.optionId };

/** The design on the canvas when the set was made: a set's starting point, or its saved version in a comparison. */
const isAsBuilt = (set: ScenarioSet, option: ScenarioOption): boolean =>
  option.kind === 'baseline' ||
  (option.kind === 'saved_version' && option.versionId === set.versionId);

export const nameOf = (set: ScenarioSet, option: ScenarioOption): string =>
  isAsBuilt(set, option) ? 'As built' : option.label;

/** An earlier option with the very same design: sizing in two ways can end in one answer. */
export const twinOf = (set: ScenarioSet, option: ScenarioOption): ScenarioOption | undefined =>
  set.options
    .slice(0, set.options.indexOf(option))
    .find((o) => o.inputHash !== null && o.inputHash === option.inputHash);

/** Whether applying the option would change the design it was computed from. */
export const changesDesign = (set: ScenarioSet, option: ScenarioOption): boolean =>
  option.patch !== null &&
  option.patch.moves.length + option.patch.sizing.length > 0 &&
  !set.options.some((o) => isAsBuilt(set, o) && o.inputHash === option.inputHash);

/** Adds or removes an option; a change to an open comparison computes it again. */
export function togglePick(pick: Picked) {
  const { picked, subject } = useOptions.getState();
  const next = isPicked(picked, pick.ref)
    ? picked.filter((p) => keyOf(p.ref) !== keyOf(pick.ref))
    : [...picked, pick].slice(0, MAX_OPTIONS);
  useOptions.setState({ picked: next });
  if (subject?.kind === 'compare') openCompare();
}

/** The current design joins a comparison that names no saved version, while there is room for it. */
function comparedRefs(picked: readonly Picked[], head: string): OptionRef[] {
  const refs = picked.map((p) => p.ref);
  const joins = refs.length < MAX_OPTIONS && !refs.some((r) => r.kind === 'version');
  return joins ? [{ kind: 'version', versionId: head }, ...refs] : refs;
}

const canCompare = (picked: readonly Picked[]) =>
  picked.length > 1 || picked.some((p) => p.ref.kind === 'scenario_option');

/** Whether the open subject has everything a request needs. */
export function isReadyToRun({ subject, picked }: Pick<OptionsState, 'subject' | 'picked'>) {
  if (!subject) return false;
  if (subject.kind === 'swap') return subject.target !== null;
  return subject.kind === 'scaling' || canCompare(picked);
}

export async function runOptions(editor: EditorPort): Promise<void> {
  const { subject, picked } = useOptions.getState();
  if (!editor.canStore || !subject || !isReadyToRun({ subject, picked })) return;
  const { load } = useScenarios.getState();
  latest += 1;
  const ticket = latest;
  const show = (next: Partial<OptionsState>) => {
    if (ticket === latest) useOptions.setState({ ...FRESH, ...next });
  };
  show({ status: 'running' });
  try {
    const versionId = await editor.save();
    if (ticket !== latest) return;
    if (!versionId) throw new Error('Your latest edits could not be saved yet.');
    const basis = basisAt(versionId, load);
    const { projectId } = editor;
    const [route, body] =
      subject.kind === 'compare'
        ? ['compare', { projectId, target: basis, options: comparedRefs(picked, versionId) }]
        : subject.kind === 'scaling'
          ? ['scaling', { projectId, basis, nodeId: subject.nodeId }]
          : ['swap', { projectId, basis, target: subject.target }];
    show({ status: 'ready', set: await api<ScenarioSet>('POST', `/api/scenarios/${route}`, body) });
  } catch (error) {
    show({ status: 'error', error: error instanceof Error ? error.message : String(error) });
  }
}

/** The load a set was computed at. */
export function loadOf(set: ScenarioSet): ScenarioLoad {
  const { surge } = set.basis;
  if (!surge) return { multiplier: 1, mode: 'sustained' };
  const { multiplier, mode, durationSec } = surge;
  return { multiplier, mode, ...(durationSec === undefined ? {} : { durationSec }) };
}

/** An option may be applied only to the version and at the load it was computed for. */
export const isCurrent = (set: ScenarioSet, versionId: string | null, load: ScenarioLoad) =>
  set.basis.versionId === versionId && sameLoad(loadOf(set), load);

const COUNTS = ['replicas', 'shards', 'partitions'];
export const canScale = (node: NodeSpec) =>
  // A provider's capacity is its own limit, not a size of ours.
  !isOutside(node) && (node.tier !== undefined || COUNTS.some((name) => name in node.config));

type NodeTarget = Extract<SwapTarget, { nodeId: string }>['target'];
const TARGETS: Record<string, { target: NodeTarget; label: string }> = {
  rdbms: { target: 'nosql.dynamodb', label: 'DynamoDB' },
  compute: { target: 'serverless.lambda', label: 'Lambda' },
  apiGateway: { target: 'loadBalancer.alb', label: 'Application Load Balancer' },
};
export const canSwap = (node: NodeSpec) => node.type in TARGETS && !standInOf(node);

/** Only a synchronous call from a compute service can move behind a queue. */
export const canQueue = (doc: ArchitectureDoc, edge: EdgeSpec) =>
  edge.mode === 'sync' && doc.nodes.some((n) => n.id === edge.source && n.type === 'compute');

export interface SwapChoice {
  target: SwapTarget;
  label: string;
  hint: string;
}
const STORES = new Set(['rdbms', 'nosql']);

/** The manual menu for one place in the design: its replacement, and a queue in front of its writes. */
export function swapChoices(
  doc: ArchitectureDoc,
  site: SwapSite,
  labelOf: (nodeId: string) => string,
): SwapChoice[] {
  const queue = (edge: EdgeSpec): SwapChoice => ({
    target: { edgeId: edge.id, target: 'queueWorker' },
    label: `Queue and worker between ${labelOf(edge.source)} and ${labelOf(edge.target)}`,
    hint: 'The caller no longer waits for the write to finish',
  });
  if ('edgeId' in site) return doc.edges.filter((e) => e.id === site.edgeId).map(queue);
  const node = doc.nodes.find((n) => n.id === site.nodeId);
  const replacement = node && TARGETS[node.type];
  if (!replacement) return [];
  const writes = doc.edges.filter(
    (e) =>
      e.source === node.id &&
      canQueue(doc, e) &&
      e.carries !== 'reads' &&
      doc.nodes.some((n) => n.id === e.target && STORES.has(n.type)),
  );
  return [
    {
      target: { nodeId: node.id, target: replacement.target },
      label: replacement.label,
      hint: `Replaces ${node.label}`,
    },
    ...writes.map(queue),
  ];
}
