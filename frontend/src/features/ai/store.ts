import type {
  AiEffort,
  ArchitectureDoc,
  BasisRequest,
  ClarificationAnswers,
  JobInput,
  ScenarioSpec,
} from '@systemcraft/domain';
import type { ReactNode } from 'react';
import { create } from 'zustand';

// AIA-09: the Assistant panel's own state. Jobs, threads and the requirement are server state (TanStack Query).

/** What this feature needs from the editor, passed in because the editor already imports this feature. */
export interface AssistantPort {
  projectId: string;
  /** Viewers read answers and proposals; they cannot ask, draft, apply or edit. */
  canEdit: boolean;
  /** Saves pending edits and returns the head version, or null when they could not be saved. */
  save: () => Promise<string | null>;
  /** The saved design at the load on screen. */
  basis: (versionId: string) => BasisRequest;
  /** The editor's own revision, to notice typing during a server call. */
  revision: () => number;
  /** Shows a version the server has just made the head, as one step that Undo takes back. */
  adopt: (versionId: string, revision: number) => Promise<void>;
  /** Moves the head back to an earlier version. */
  restore: (versionId: string) => Promise<void>;
  runScenario: (spec: ScenarioSpec) => void;
  /** Opens the failure tests, which only the user runs. */
  openFailures: () => void;
  /** Puts a design on the canvas as the user's own edit, one undo step, and saves it. */
  edit: (doc: ArchitectureDoc) => Promise<void>;
  /** Selects a component and brings it into view. */
  focusNode: (nodeId: string) => void;
  /** The traffic assumptions of a draft, or of the canvas, where they can be changed (AIA-10). */
  trafficShares: (draft?: ArchitectureDoc) => ReactNode;
}

export type AssistantTab = 'ask' | 'draft' | 'optimise' | 'review' | 'requirements';

export type ArchitectInput = Extract<JobInput, { kind: 'architect' }>;

interface Draft {
  text: string;
  /** The job on screen, and the text it was sent with. */
  jobId: string | null;
  sentText: string;
  answers: ClarificationAnswers | null;
  /** "Describe it": the project is new, so the text is sent as soon as its editor is open. */
  autoSend: boolean;
  /** "From a description": the Architect starts on this draft as soon as it is checked. */
  thenOptimise: boolean;
}

interface AssistantState {
  projectId: string | null;
  open: boolean;
  tab: AssistantTab;
  /** The dock's two views: the Assistant, or the project's AI runs. */
  view: 'assistant' | 'runs';
  draft: Draft;
  threadId: string | null;
  /** A question put into the Ask box from elsewhere; the person reads it and sends it. */
  suggestedQuestion: string | null;
  /** The question being answered. */
  asked: { jobId: string; question: string } | null;
  /** The Architect job on screen, and one that still has to be sent. */
  optimise: { jobId: string | null; request: ArchitectInput | null };
  /** The AI effort level used for every job this project submits. */
  effort: AiEffort;
  /** The workspace whose default already seeded `effort`; null before the settings reply arrives. */
  effortWorkspace: string | null;
  /** Somebody picked `effort` in the selector; otherwise it follows the workspace default. */
  effortChosen: boolean;
  set: (patch: Partial<Omit<AssistantState, 'set' | 'draft'>>) => void;
  setDraft: (patch: Partial<Draft>) => void;
}

const NO_DRAFT: Draft = {
  text: '',
  jobId: null,
  sentText: '',
  answers: null,
  autoSend: false,
  thenOptimise: false,
};
const NO_SEARCH = { jobId: null, request: null };

export const useAssistant = create<AssistantState>((set) => ({
  projectId: null,
  open: false,
  tab: 'ask',
  view: 'assistant',
  draft: NO_DRAFT,
  threadId: null,
  suggestedQuestion: null,
  asked: null,
  optimise: NO_SEARCH,
  effort: 'medium',
  effortWorkspace: null,
  effortChosen: false,
  set: (patch) => set(patch),
  setDraft: (patch) => set((s) => ({ draft: { ...s.draft, ...patch } })),
}));

/**
 * The level a job asks for. Until somebody picked one or the workspace's settings are here, it asks for none and the
 * server uses the workspace default: a job must not run at a level nobody chose.
 */
export const jobEffort = ({
  effort,
  effortChosen,
  effortWorkspace,
}: Pick<AssistantState, 'effort' | 'effortChosen' | 'effortWorkspace'>): { effort?: AiEffort } =>
  effortChosen || effortWorkspace !== null ? { effort } : {};

const threadKey = (projectId: string) => `systemcraft.advisor.${projectId}`;

/** This browser's conversation about the project; storage may be blocked, and then it lasts until a reload. */
function storedThread(projectId: string): string | null {
  try {
    return localStorage.getItem(threadKey(projectId));
  } catch {
    return null;
  }
}

export function rememberThread(projectId: string, threadId: string | null) {
  useAssistant.setState({ threadId });
  try {
    if (threadId) localStorage.setItem(threadKey(projectId), threadId);
    else localStorage.removeItem(threadKey(projectId));
  } catch {
    // Kept in memory only.
  }
}

const draftKey = (projectId: string) => `systemcraft.draft.${projectId}`;

/** The draft on screen survives a reload of this tab: its job is stored on the server, only the link to it is not. */
export function rememberDraft(patch: Pick<Draft, 'jobId' | 'sentText' | 'answers'>) {
  const { projectId, setDraft } = useAssistant.getState();
  setDraft({ ...patch, text: patch.sentText || useAssistant.getState().draft.text });
  if (!projectId) return;
  try {
    if (patch.jobId) {
      const { jobId, sentText } = patch;
      sessionStorage.setItem(draftKey(projectId), JSON.stringify({ jobId, sentText }));
    } else sessionStorage.removeItem(draftKey(projectId));
  } catch {
    // Kept in memory only.
  }
}

function storedDraft(projectId: string): Draft {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(draftKey(projectId)) ?? 'null');
    if (typeof saved === 'object' && saved !== null && 'jobId' in saved && 'sentText' in saved) {
      const sentText = String(saved.sentText);
      return { ...NO_DRAFT, text: sentText, sentText, jobId: String(saved.jobId) };
    }
  } catch {
    // Nothing usable was stored.
  }
  return NO_DRAFT;
}

const searchKey = (projectId: string) => `systemcraft.architect.${projectId}`;

/** The search on screen survives a reload of this tab, like a draft. */
export function rememberSearch(jobId: string | null) {
  const { projectId } = useAssistant.getState();
  useAssistant.setState({ optimise: { jobId, request: null } });
  if (!projectId) return;
  try {
    if (jobId) sessionStorage.setItem(searchKey(projectId), jobId);
    else sessionStorage.removeItem(searchKey(projectId));
  } catch {
    // Kept in memory only.
  }
}

function storedSearch(projectId: string): string | null {
  try {
    return sessionStorage.getItem(searchKey(projectId));
  } catch {
    return null;
  }
}

// Jobs that start by themselves are paid for, so each is claimed before it is sent. An effect can run twice with the
// same props (React's StrictMode, or a panel closed and opened again); only the store knows what was already taken.

/** The text "Describe it" left to be sent, once; null when there is none or it has been taken. */
export function takeAutoSend(): string | null {
  const { draft, setDraft } = useAssistant.getState();
  if (!draft.autoSend) return null;
  setDraft({ autoSend: false });
  return draft.text;
}

/** Whether the Architect should start on the draft that has just finished, answered with yes once. */
export function takeThenOptimise(): boolean {
  const { draft, setDraft } = useAssistant.getState();
  if (!draft.thenOptimise) return false;
  setDraft({ thenOptimise: false });
  return true;
}

const takenSearches = new WeakSet<ArchitectInput>();
/** Whether this request still has to be sent, answered with yes once. */
export function takeSearch(request: ArchitectInput): boolean {
  if (takenSearches.has(request)) return false;
  takenSearches.add(request);
  return true;
}

/** Asks for an Architect job from anywhere: the Optimise tab opens and sends it. */
export const requestSearch = (request: ArchitectInput) =>
  useAssistant.setState({ open: true, tab: 'optimise', optimise: { jobId: null, request } });

/** Opening another project starts clean; the project "Describe it" has just made keeps its text. */
export function enterProject(projectId: string) {
  if (useAssistant.getState().projectId === projectId) return;
  useAssistant.setState({
    projectId,
    open: false,
    tab: 'ask',
    draft: storedDraft(projectId),
    threadId: storedThread(projectId),
    suggestedQuestion: null,
    asked: null,
    optimise: { jobId: storedSearch(projectId), request: null },
  });
}

/** "Describe it" on the start screen: the new project opens with its draft under way. */
export function describeProject(projectId: string, text: string) {
  useAssistant.setState({
    projectId,
    // The default may have changed since it was last read, and this draft is sent before it is read again.
    ...(useAssistant.getState().effortChosen ? {} : { effortWorkspace: null }),
    open: true,
    tab: 'draft',
    draft: { ...NO_DRAFT, text, autoSend: true },
    threadId: null,
    asked: null,
    optimise: NO_SEARCH,
  });
}

/** Opens Ask with a question filled in. Nothing is sent, so nothing is spent by a click elsewhere. */
export const suggestQuestion = (question: string) =>
  useAssistant.setState({
    open: true,
    tab: 'ask',
    view: 'assistant',
    suggestedQuestion: question,
  });

export const openAssistant = (tab: AssistantTab) =>
  useAssistant.setState({ open: true, tab, view: 'assistant' });
