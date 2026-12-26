import { useReactFlow } from '@xyflow/react';
import { Command } from 'cmdk';
import {
  Copy,
  CopyPlus,
  Download,
  History,
  Keyboard,
  FileImage,
  FileText,
  LayoutGrid,
  Maximize,
  PanelBottom,
  PanelLeft,
  PanelRight,
  PencilRuler,
  Redo2,
  Save,
  Search,
  Sparkles,
  SquareDashedMousePointer,
  Trash2,
  Undo2,
  Workflow,
} from 'lucide-react';
import { Dialog as D } from 'radix-ui';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { openAssistant } from '@/features/ai';
import { Kbd } from '@/shared/ui';
import { tidy } from '../canvas/Canvas';
import { fitAll } from '../canvas/viewport';
import { priceHint } from '../model/catalog';
import { deleteSelection, duplicateSelection, redo, selectAll, undo } from '../model/commands';
import { useCatalogIndex } from '../model/context';
import { familyIcon } from '../model/meta';
import { useEditor } from '../model/store';
import { useView } from '../model/view';
import { usePlaceVariant } from '../palette/usePlaceVariant';
import { flush } from '../sync/autosave';
import { modKey } from './EditorHeader';
import { useExports } from '../export/useExports';
import { useProjectFile } from './projectFile';

const itemClass =
  'flex h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm text-text select-none data-[disabled=true]:cursor-default data-[disabled=true]:text-muted data-[selected=true]:bg-tile-hover [&_svg]:h-4 [&_svg]:w-4 [&_svg]:shrink-0 [&_svg]:text-muted';
const groupClass =
  '[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-subtle [&_[cmdk-group-heading]]:uppercase';

/** ⌘K (EDT-04): search components to place and run editor actions from one list. */
export function CommandPalette({ projectId, name }: { projectId: string; name: string }) {
  const open = useView((s) => s.commandOpen);
  const set = useView((s) => s.set);
  const readOnly = useEditor((s) => s.readOnly);
  const hasSelection = useEditor((s) => s.selection.nodes.length + s.selection.edges.length > 0);
  const index = useCatalogIndex();
  const place = usePlaceVariant();
  const flow = useReactFlow();
  const navigate = useNavigate();
  const file = useProjectFile(name);
  const exports = useExports(projectId, name);

  const close = () => set({ commandOpen: false });
  const run = (action: () => void) => () => {
    close();
    // Let the dialog return focus before the action moves it (fit, tidy, panels).
    requestAnimationFrame(action);
  };

  return (
    <D.Root open={open} onOpenChange={(next) => set({ commandOpen: next })}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px]" />
        <D.Content
          aria-describedby={undefined}
          className="fixed top-[14vh] left-1/2 z-50 w-[min(92vw,560px)] -translate-x-1/2 overflow-hidden rounded-2xl border border-line bg-surface shadow-panel motion-safe:animate-[pop_120ms_ease-out]"
        >
          <D.Title className="sr-only">Command palette</D.Title>
          <Command label="Command palette" loop>
            <div className="flex items-center gap-2 border-b border-line px-3">
              <Search className="h-4 w-4 shrink-0 text-subtle" />
              <Command.Input
                autoFocus
                placeholder={readOnly ? 'Search actions…' : 'Search components and actions…'}
                className="h-11 w-full bg-transparent text-sm text-text outline-none placeholder:text-subtle"
              />
              <Kbd>Esc</Kbd>
            </div>
            <Command.List className="max-h-[min(60vh,420px)] overflow-y-auto p-1.5">
              <Command.Empty className="px-2 py-6 text-center text-sm text-muted">
                Nothing matches.
              </Command.Empty>

              <Command.Group heading="Actions" className={groupClass}>
                {!readOnly && (
                  <>
                    <Entry icon={<Save />} keys={[modKey, 'S']} onSelect={run(() => void flush())}>
                      Save now
                    </Entry>
                    <Entry icon={<Undo2 />} keys={[modKey, 'Z']} onSelect={run(undo)}>
                      Undo
                    </Entry>
                    <Entry icon={<Redo2 />} keys={[modKey, '⇧', 'Z']} onSelect={run(redo)}>
                      Redo
                    </Entry>
                    <Entry
                      icon={<Workflow />}
                      keys={['L']}
                      onSelect={run(() => void tidy(flow.fitView))}
                    >
                      Tidy the layout
                    </Entry>
                    <Entry
                      icon={<SquareDashedMousePointer />}
                      keys={[modKey, 'A']}
                      onSelect={run(selectAll)}
                    >
                      Select everything
                    </Entry>
                    <Entry
                      icon={<CopyPlus />}
                      keys={[modKey, 'D']}
                      disabled={!hasSelection}
                      onSelect={run(duplicateSelection)}
                    >
                      Duplicate the selection
                    </Entry>
                    <Entry
                      icon={<Trash2 />}
                      keys={['Del']}
                      disabled={!hasSelection}
                      onSelect={run(deleteSelection)}
                    >
                      Delete the selection
                    </Entry>
                  </>
                )}
                <Entry
                  icon={<Maximize />}
                  keys={['F']}
                  onSelect={run(() => void fitAll(flow.fitView))}
                >
                  Fit the design to the screen
                </Entry>
                <Entry icon={<Sparkles />} onSelect={run(() => openAssistant('ask'))}>
                  Ask the assistant
                </Entry>
                {!readOnly && (
                  <Entry icon={<PencilRuler />} onSelect={run(() => openAssistant('draft'))}>
                    Draft a design from a description
                  </Entry>
                )}
                <Entry icon={<History />} onSelect={run(() => set({ historyOpen: true }))}>
                  Version history
                </Entry>
                <Entry
                  icon={<PanelBottom />}
                  onSelect={run(() => set({ dockOpen: !useView.getState().dockOpen }))}
                >
                  Show or hide the results
                </Entry>
                {!readOnly && (
                  <Entry
                    icon={<PanelLeft />}
                    onSelect={run(() => set({ paletteOpen: !useView.getState().paletteOpen }))}
                  >
                    Show or hide the palette
                  </Entry>
                )}
                <Entry
                  icon={<PanelRight />}
                  onSelect={run(() => set({ inspectorOpen: !useView.getState().inspectorOpen }))}
                >
                  Show or hide the inspector
                </Entry>
                <Entry
                  icon={<Keyboard />}
                  keys={['?']}
                  onSelect={run(() => set({ shortcutsOpen: true }))}
                >
                  Keyboard shortcuts
                </Entry>
              </Command.Group>

              <Command.Group heading="Project" className={groupClass}>
                <Entry icon={<Copy />} disabled={file.busy} onSelect={run(file.duplicateProject)}>
                  Duplicate project
                </Entry>
                <Entry icon={<Download />} onSelect={run(file.exportJson)}>
                  Export as JSON
                </Entry>
                <Entry
                  icon={<FileImage />}
                  disabled={exports.busy}
                  onSelect={run(() => exports.exportImage('png'))}
                >
                  Export as PNG
                </Entry>
                <Entry
                  icon={<FileImage />}
                  disabled={exports.busy}
                  onSelect={run(() => exports.exportImage('svg'))}
                >
                  Export as SVG
                </Entry>
                <Entry
                  icon={<FileText />}
                  disabled={exports.busy}
                  onSelect={run(exports.exportPdf)}
                >
                  Export as PDF report
                </Entry>
                <Entry icon={<LayoutGrid />} onSelect={run(() => void navigate('/'))}>
                  All projects
                </Entry>
              </Command.Group>

              {!readOnly && (
                <Command.Group heading="Add a component" className={groupClass}>
                  {index.groups.flatMap((g) =>
                    g.families.flatMap(({ family, variants }) =>
                      variants
                        .filter((v) => v.selectable)
                        .map((variant) => {
                          const Icon = familyIcon(variant.family);
                          return (
                            <Entry
                              key={variant.id}
                              value={`add ${variant.id}`}
                              keywords={[variant.label, family.label, g.group, variant.id]}
                              icon={<Icon />}
                              hint={priceHint(index, variant.id) ?? undefined}
                              onSelect={run(() => place(variant))}
                            >
                              <span className="truncate">{variant.label}</span>
                              <span className="ml-1.5 truncate text-xs text-subtle">
                                {family.label}
                              </span>
                            </Entry>
                          );
                        }),
                    ),
                  )}
                </Command.Group>
              )}
            </Command.List>
            <div className="flex items-center gap-3 border-t border-line px-3 py-2 text-[11px] text-subtle">
              <span className="flex items-center gap-1">
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd> move
              </span>
              <span className="flex items-center gap-1">
                <Kbd>Enter</Kbd> run
              </span>
              <span className="ml-auto">
                {readOnly ? 'View only' : 'Components land beside the selection'}
              </span>
            </div>
          </Command>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

function Entry({
  icon,
  keys,
  hint,
  value,
  keywords,
  disabled,
  onSelect,
  children,
}: {
  icon: ReactNode;
  keys?: string[];
  hint?: string;
  value?: string;
  keywords?: string[];
  disabled?: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <Command.Item
      value={value}
      keywords={keywords}
      disabled={disabled}
      onSelect={onSelect}
      className={itemClass}
    >
      {icon}
      <span className="flex min-w-0 flex-1 items-baseline">{children}</span>
      {hint && <span className="shrink-0 text-[11px] text-subtle tabular-nums">{hint}</span>}
      {keys && (
        <span className="flex shrink-0 items-center gap-0.5">
          {keys.map((k) => (
            <Kbd key={k}>{k}</Kbd>
          ))}
        </span>
      )}
    </Command.Item>
  );
}
