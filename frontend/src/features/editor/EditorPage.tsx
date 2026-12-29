import type { ArchitectureDoc } from '@systemcraft/domain';
import { useQuery } from '@tanstack/react-query';
import { ReactFlowProvider, useReactFlow } from '@xyflow/react';
import {
  ChevronDown,
  FileWarning,
  FlaskConical,
  PanelLeft,
  PanelRight,
  ServerCrash,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import {
  PreviewAlerts,
  ResultsDock,
  RunInspector,
  VerdictBar,
  checkPreviewDigests,
  initPreview,
  preloadResultsPanels,
  requestPreview,
  resetPreview,
  setPreviewPolicy,
  setPreviewTypingDebounce,
  useInspectorDeepLink,
  usePreview,
} from '@/features/results';
import {
  BottleneckBanner,
  CompareButton,
  type EditorPort,
  FailureButton,
  FailureStrip,
  resetOptions,
  resetScenarios,
  ScenarioBar,
  SurgeSummary,
  useScenarios,
} from '@/features/scenarios';
import { enterProject, openReport, ReportDialog, useAssistant } from '@/features/ai';
import { SwitchWorkspaceOffer, workspaceOfMissing } from '@/features/identity';
import type { Role } from '@systemcraft/domain';
import {
  fetchVersion,
  keys,
  useCatalog,
  useMe,
  useMeta,
  useProject,
  usePreviewBundle,
  useVersionFindings,
} from '@/shared/api/queries';
import { blockingError, refreshError } from '@/shared/api/refresh';
import { Tour } from '@/shared/tour';
import { Button, EmptyState, Spinner, Tooltip, cn } from '@/shared/ui';
import { viewport } from './canvas/viewport';
import { ConflictDialog, ShortcutsDialog, UnsavedChangesDialog } from './chrome/Dialogs';
import { CommandPalette } from './chrome/CommandPalette';
import { EditorHeader } from './chrome/EditorHeader';
import { HistoryPanel } from './chrome/HistoryPanel';
import { StatusBar } from './chrome/StatusBar';
import { EditorKeys } from './EditorKeys';
import { EditorSkeleton } from './EditorSkeleton';
import { indexCatalog } from './model/catalog';
import { CatalogContext } from './model/context';
import { undo, useEditor } from './model/store';
import { useView } from './model/view';
import { EditorPanels } from './EditorPanels';
import { EditorAssistant } from './EditorAssistant';
import { ScenarioOptions } from './ScenarioOptions';
import { flush, schedule, setAutosaveIdleMs } from './sync/autosave';
import { useAutosave } from './sync/useAutosave';
import { EDITOR_TOUR, VIEWER_TOUR } from './tour';
import { useNarrow } from './useNarrow';
import { WorkloadBar } from './workload/WorkloadBar';

/** Saves pending edits for a server scenario, which always starts from a saved version. */
async function saveHead(): Promise<string | null> {
  await flush();
  const s = useEditor.getState();
  return s.rev === s.savedRev ? s.headVersionId : null;
}

/** One undo step, saved at once, so the applied design is the version the next scenario starts from. */
async function applyDoc(doc: ArchitectureDoc): Promise<void> {
  useEditor.getState().applyDoc(doc);
  await flush();
  toast.success('Applied to your design', { action: { label: 'Undo', onClick: undo } });
}

/** Only these parts of the document change the engine's answer; moving a node never re-runs it. */
const computeInputsChanged = (a: ArchitectureDoc, b: ArchitectureDoc) =>
  a.nodes !== b.nodes ||
  a.edges !== b.edges ||
  a.workload !== b.workload ||
  a.constraints !== b.constraints ||
  a.settings !== b.settings ||
  a.groups !== b.groups;

export function EditorPage() {
  const { projectId = '' } = useParams();
  useEffect(() => enterProject(projectId), [projectId]);
  const project = useProject(projectId);
  const { data: me } = useMe();
  const userId = me?.user.userId ?? null;
  const role = project.data?.project.role;
  const catalog = useCatalog();
  const bundle = usePreviewBundle();
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const headId = project.data?.head?.versionId;
  const version = useQuery({
    queryKey: keys.version(headId ?? 'none'),
    queryFn: () => fetchVersion(headId!),
    enabled: Boolean(headId) && loadedFor !== projectId,
    staleTime: Infinity,
  });
  const index = useMemo(() => (catalog.data ? indexCatalog(catalog.data) : null), [catalog.data]);

  useEffect(() => preloadResultsPanels(), []);

  // RES-01: the worker gets the unchanged preview bundle once per digest, checked against /api/meta.
  const meta = useMeta();
  useEffect(() => {
    if (bundle.data) void initPreview(bundle.data);
  }, [bundle.data]);
  useEffect(() => {
    if (!meta.data) return;
    checkPreviewDigests(meta.data.digests);
    // Module 04 P-6: the platform's browser settings.
    setAutosaveIdleMs(meta.data.editor.autosaveIdleMs);
    setPreviewTypingDebounce(meta.data.editor.typingDebounceMs);
  }, [meta.data]);

  // RES-FR-04: a requirement or trait change refreshes G4 and G5 only; the engine result stays.
  const requirement = project.data?.requirement ?? null;
  useEffect(() => {
    void setPreviewPolicy({ requirement, traits: requirement?.traits ?? [] });
  }, [requirement]);

  useEffect(() => {
    if (loadedFor === projectId) return;
    // A draft that could not be saved (the session ended mid-work) outlives the editor; keep it and
    // save it on top of its own parent, rebasing if the head moved meanwhile.
    const local = useEditor.getState();
    if (!userId || !role) return;
    if (
      local.projectId === projectId &&
      local.userId === userId &&
      role !== 'viewer' &&
      local.rev !== local.savedRev
    ) {
      local.patchSync({ saving: false, saveError: null, verifying: false, readOnly: false });
      setLoadedFor(projectId);
      resetPreview();
      resetScenarios();
      resetOptions();
      requestPreview(local.doc);
      schedule(0);
      return;
    }
    if (!version.data || version.data.projectId !== projectId) return;
    useEditor.getState().load({
      projectId,
      userId,
      readOnly: role === 'viewer',
      versionId: version.data.versionId,
      doc: version.data.doc,
      inputOrigins: version.data.inputOrigins,
      state: version.data.state,
      hashes:
        version.data.inputHash && version.data.resultHash
          ? { inputHash: version.data.inputHash, resultHash: version.data.resultHash }
          : null,
      at: version.data.createdAt,
    });
    setLoadedFor(projectId);
    resetPreview();
    resetScenarios();
    resetOptions();
    requestPreview(version.data.doc);
  }, [version.data, projectId, loadedFor, userId, role]);

  // An owner can change someone's role while they have the project open; follow it on the next refetch.
  useEffect(() => {
    if (!role || loadedFor !== projectId) return;
    const readOnly = role === 'viewer';
    if (useEditor.getState().readOnly !== readOnly) useEditor.getState().patchSync({ readOnly });
  }, [role, loadedFor, projectId]);

  useEffect(
    () =>
      useEditor.subscribe((s, prev) => {
        if (s.doc !== prev.doc && computeInputsChanged(s.doc, prev.doc)) requestPreview(s.doc);
      }),
    [],
  );

  useEffect(() => {
    document.title = project.data ? `${project.data.project.name} · SystemCraft` : 'SystemCraft';
    return () => void (document.title = 'SystemCraft');
  }, [project.data]);

  // Once the editor is open, a failed refresh must not unmount it (and with it autosave and the leave
  // guards); it only warns. Saving reports its own errors.
  const stale = refreshError(project, catalog, bundle);
  useEffect(() => {
    if (!stale) return;
    toast.warning('Could not refresh from the server', {
      id: 'editor-refresh',
      description:
        'Your design stays open, and unsaved edits keep retrying until the server answers.',
    });
  }, [stale]);

  const failed = blockingError(project, catalog, version, bundle);
  if (failed) {
    const missing = 'status' in failed && failed.status === 404;
    // IAM-FR-17: a link to a project of another of the user's workspaces offers to switch.
    const elsewhere = workspaceOfMissing(failed);
    if (elsewhere) {
      return (
        <EmptyState
          icon={<FileWarning className="h-6 w-6" />}
          title="This project is in another workspace"
          className="h-full"
          action={
            <div className="flex gap-2">
              <SwitchWorkspaceOffer
                workspaceId={elsewhere.workspaceId}
                workspaceName={elsewhere.workspaceName}
                onSwitched={() => void project.refetch()}
              />
              <Button asChild variant="secondary">
                <Link to="/">All projects</Link>
              </Button>
            </div>
          }
        >
          It belongs to {elsewhere.workspaceName}, where you are also a member.
        </EmptyState>
      );
    }
    return (
      <EmptyState
        icon={missing ? <FileWarning className="h-6 w-6" /> : <ServerCrash className="h-6 w-6" />}
        title={missing ? 'Project not found' : 'Could not open the project'}
        className="h-full"
        action={
          <div className="flex gap-2">
            {!missing && (
              <Button
                variant="primary"
                onClick={() => {
                  void project.refetch();
                  void catalog.refetch();
                  void bundle.refetch();
                  void version.refetch();
                }}
              >
                Retry
              </Button>
            )}
            <Button asChild variant="secondary">
              <Link to="/">All projects</Link>
            </Button>
          </div>
        }
      >
        {missing ? 'It may have been deleted, or you no longer have access.' : failed.message}
      </EmptyState>
    );
  }
  if (project.data && !project.data.head) {
    return (
      <EmptyState
        icon={<FileWarning className="h-6 w-6" />}
        title="This project has no saved version"
        className="h-full"
        action={
          <Button asChild variant="secondary">
            <Link to="/">All projects</Link>
          </Button>
        }
      >
        Create a new project from the projects page.
      </EmptyState>
    );
  }
  if (!project.data || !index || loadedFor !== projectId) return <EditorSkeleton />;

  return (
    <CatalogContext.Provider value={index}>
      <ReactFlowProvider>
        <Workspace
          projectId={projectId}
          name={project.data.project.name}
          role={project.data.project.role}
        />
      </ReactFlowProvider>
    </CatalogContext.Provider>
  );
}

function Workspace({ projectId, name, role }: { projectId: string; name: string; role: Role }) {
  const readOnly = role === 'viewer';
  const { leaving, unsaved } = useAutosave();
  const narrow = useNarrow();
  const flow = useReactFlow();
  const view = useView();
  const result = usePreview((s) => s.result);
  const status = usePreview((s) => s.status);
  const nodes = useEditor((s) => s.doc.nodes);
  useInspectorDeepLink();
  const select = useEditor((s) => s.select);
  const hasSelection = useEditor((s) => s.selection.nodes.length + s.selection.edges.length > 0);
  // Module 10: findings stored for the saved head that the preview cannot compute (break-evens, reviewer).
  const savedFindings = useVersionFindings(projectId, useProject(projectId).data?.head?.versionId);

  const editor = useMemo<EditorPort>(
    () => ({ projectId, canStore: !readOnly, save: saveHead, apply: applyDoc }),
    [projectId, readOnly],
  );
  const savedHead = useEditor((s) => (s.rev === s.savedRev ? s.headVersionId : null));
  // A burst adds its own regime: show it while it exists.
  const burst = useScenarios((s) => s.load.multiplier > 1 && s.load.mode === 'burst');
  useEffect(() => {
    if (burst) useView.getState().set({ regime: 'surge' });
    else if (useView.getState().regime === 'surge') useView.getState().set({ regime: 'baseline' });
  }, [burst]);

  // One drawer at a time on narrow screens; the inspector starts closed there.
  useEffect(() => {
    if (narrow) useView.getState().set({ paletteOpen: false, inspectorOpen: false });
    else useView.getState().set({ paletteOpen: !readOnly, inspectorOpen: true });
  }, [narrow, readOnly]);
  useEffect(() => {
    if (!narrow) return;
    useView
      .getState()
      .set(hasSelection ? { inspectorOpen: true, paletteOpen: false } : { inspectorOpen: false });
  }, [narrow, hasSelection]);

  const labelOf = useCallback((id: string) => nodes.find((n) => n.id === id)?.label ?? id, [nodes]);
  const nodeToFix = readOnly ? undefined : (id: string) => nodes.find((n) => n.id === id);
  const focusNode = useCallback(
    (id: string) => {
      select({ nodes: [id], edges: [] });
      viewport.fitted = false;
      void flow.fitView({ nodes: [{ id }], duration: 300, maxZoom: 1.2, padding: '30%' });
    },
    [flow, select],
  );

  // The AI panel takes the inspector's place while it is open, so the canvas keeps room to work in.
  const aiOpen = useAssistant((s) => s.open);
  useEffect(() => {
    if (aiOpen) useView.getState().set({ inspectorOpen: false });
  }, [aiOpen]);

  const [scenariosOpen, setScenariosOpen] = useState(false);

  const togglePalette = () =>
    view.set({ paletteOpen: !view.paletteOpen, ...(narrow ? { inspectorOpen: false } : {}) });
  const toggleInspector = () => {
    // One panel on the right at a time: the inspector or the AI panel (its state is kept).
    if (!view.inspectorOpen && !narrow) useAssistant.setState({ open: false });
    view.set({ inspectorOpen: !view.inspectorOpen, ...(narrow ? { paletteOpen: false } : {}) });
  };

  return (
    <div className="flex h-full flex-col bg-page text-text">
      <EditorHeader projectId={projectId} name={name} role={role} />
      {/* The AI panel docks beside everything under the header, so the canvas gives way to it. */}
      <div className="relative flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <WorkloadBar />
          <VerdictBar
            empty={nodes.length === 0}
            result={result}
            status={status}
            regime={view.regime}
            onRegime={(regime) => view.set({ regime })}
            labelOf={labelOf}
            onFocusNode={focusNode}
            onShowIssues={() => view.set({ dockOpen: true, dockTab: 'issues' })}
            extra={
              <div className="flex items-center gap-1">
                {!readOnly && (
                  <Tooltip content={view.paletteOpen ? 'Hide components' : 'Show components'}>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Components panel"
                      aria-pressed={view.paletteOpen}
                      onClick={togglePalette}
                    >
                      <PanelLeft className="h-4 w-4" />
                    </Button>
                  </Tooltip>
                )}
                <Tooltip content={view.inspectorOpen ? 'Hide inspector' : 'Show inspector'}>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Inspector panel"
                    aria-pressed={view.inspectorOpen}
                    onClick={toggleInspector}
                  >
                    <PanelRight className="h-4 w-4" />
                  </Button>
                </Tooltip>
              </div>
            }
          />
          <div className="flex items-center border-b border-line bg-surface/40 px-3 py-1 md:hidden">
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={scenariosOpen}
              aria-controls="scenario-tools"
              onClick={() => setScenariosOpen((open) => !open)}
            >
              <FlaskConical className="size-3.5" aria-hidden />
              Scenarios
              <ChevronDown
                className={cn('size-3.5 transition-transform', scenariosOpen && 'rotate-180')}
                aria-hidden
              />
            </Button>
          </div>
          <div
            id="scenario-tools"
            role="region"
            aria-label="Scenarios"
            className={cn(
              'flex-wrap items-center gap-x-5 gap-y-2 border-b border-line bg-surface/40 px-3 py-1.5 md:flex',
              scenariosOpen ? 'flex' : 'hidden',
            )}
          >
            <ScenarioBar editor={editor} />
            {!readOnly && <CompareButton />}
            <FailureButton />
            {result?.valid && (
              <BottleneckBanner
                result={result}
                regime={view.regime}
                labelOf={labelOf}
                onFocusNode={focusNode}
                nodeToFix={nodeToFix}
              />
            )}
          </div>
          <SurgeSummary
            editor={editor}
            currentVersionId={savedHead}
            labelOf={labelOf}
            onFocusNode={focusNode}
            onReport={openReport}
          />
          <FailureStrip labelOf={labelOf} nodeToFix={nodeToFix} />
          <PreviewAlerts />
          <EditorPanels
            narrow={narrow}
            showPalette={view.paletteOpen && !readOnly}
            showInspector={view.inspectorOpen}
            dockOpen={view.dockOpen}
            dock={(fill) => (
              <ResultsDock
                empty={nodes.length === 0}
                fill={fill}
                regime={view.regime}
                open={view.dockOpen}
                onOpenChange={(dockOpen) => view.set({ dockOpen })}
                tab={view.dockTab}
                onTab={(dockTab) => view.set({ dockTab })}
                labelOf={labelOf}
                onSelectNode={focusNode}
                onSelectEdge={(id) => select({ nodes: [], edges: [id] })}
                highlightedPath={view.highlightedPath}
                onHighlightPath={(highlightedPath) => view.set({ highlightedPath })}
                savedFindings={savedFindings.data?.findings}
              />
            )}
          />
        </div>
        <EditorAssistant editor={editor} onFocusNode={focusNode} />
      </div>
      <StatusBar />
      <EditorKeys />
      <ShortcutsDialog />
      <CommandPalette projectId={projectId} name={name} />
      <ConflictDialog />
      <UnsavedChangesDialog choice={unsaved} />
      <HistoryPanel projectId={projectId} />
      <ScenarioOptions editor={editor} labelOf={labelOf} />
      <ReportDialog projectId={projectId} readOnly={readOnly} />
      <RunInspector projectId={projectId} onSelectNode={focusNode} />
      <Tour id="editor" steps={readOnly ? VIEWER_TOUR : EDITOR_TOUR} ready />
      {leaving && (
        <div
          role="status"
          className="fixed inset-x-0 top-14 z-50 mx-auto flex w-fit items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-xs shadow-panel"
        >
          <Spinner className="h-3.5 w-3.5" /> Saving before you leave…
        </div>
      )}
    </div>
  );
}
