import {
  Check,
  ChevronDown,
  Copy,
  Download,
  FileImage,
  FileText,
  FolderOpen,
  History,
  Keyboard,
  LayoutGrid,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { DropdownMenu as M } from 'radix-ui';
import { type ReactNode, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { useCreateProject, useMeta, useProjects } from '@/shared/api/queries';
import { relativeTime } from '@/shared/format';
import { Spinner, Tooltip, cn } from '@/shared/ui';
import { useView } from '../model/view';
import { useExports } from '../export/useExports';
import { useProjectFile } from './projectFile';

/** `editor.recentProjects`: the code default until `/api/meta` delivers the platform's (P-6). */
const RECENT = 8;

/**
 * Project menu (EDT-08). Every switch is an ordinary navigation, so the editor's leave guard saves
 * pending edits before the next project opens. Recent projects reuse the projects list cache.
 */
export function ProjectMenu({
  projectId,
  name,
  canRename,
  onRename,
  onDelete,
}: {
  projectId: string;
  name: string;
  canRename: boolean;
  onRename: () => void;
  /** Offered only to who may delete the project (D-49). */
  onDelete?: (() => void) | undefined;
}) {
  const navigate = useNavigate();
  const projects = useProjects();
  const recentCount = useMeta().data?.editor.recentProjects ?? RECENT;
  const create = useCreateProject();
  const file = useProjectFile(name);
  const exports = useExports(projectId, name);
  const openHistory = () => useView.getState().set({ historyOpen: true });
  // The active workspace's projects, most recently edited first (the list query's own order).
  const recent = useMemo(
    () => (projects.data?.pages[0]?.projects ?? []).slice(0, recentCount),
    [projects.data, recentCount],
  );
  // Runs once the menu has closed, instead of Radix returning focus to the trigger.
  const afterClose = useRef<(() => void) | null>(null);

  const createProject = (name: string, sample: 'I1' | null) =>
    create.mutate(
      { name, sample },
      {
        onSuccess: ({ project }) => void navigate(`/p/${project.projectId}`),
        onError: (error) =>
          toast.error('Could not create the project', { description: error.message }),
      },
    );

  const busy = create.isPending || file.busy;

  return (
    <M.Root>
      <Tooltip content="Project menu">
        <M.Trigger
          aria-label="Project menu"
          className="flex h-7 w-6 shrink-0 items-center justify-center rounded-md text-muted hover:bg-tile-hover hover:text-text focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none data-[state=open]:bg-tile-hover data-[state=open]:text-text"
        >
          {busy ? <Spinner className="h-3.5 w-3.5" /> : <ChevronDown className="h-4 w-4" />}
        </M.Trigger>
      </Tooltip>
      <M.Portal>
        <M.Content
          align="start"
          loop
          sideOffset={8}
          collisionPadding={8}
          onCloseAutoFocus={(event) => {
            if (!afterClose.current) return;
            event.preventDefault();
            afterClose.current();
            afterClose.current = null;
          }}
          className="z-50 w-72 rounded-xl border border-line bg-surface p-1.5 shadow-panel motion-safe:animate-[pop_120ms_ease-out]"
        >
          {canRename && (
            <Item icon={<Pencil />} onSelect={() => (afterClose.current = onRename)}>
              Rename
            </Item>
          )}
          <Item icon={<History />} onSelect={openHistory}>
            Version history
          </Item>
          <Item icon={<Copy />} onSelect={file.duplicateProject}>
            Duplicate project
          </Item>
          <Item
            icon={<Keyboard />}
            hint="?"
            onSelect={() => useView.getState().set({ shortcutsOpen: true })}
          >
            Keyboard shortcuts
          </Item>
          <Separator />
          <M.Label className="px-2 pt-1.5 pb-1 text-xs font-medium text-muted">Export</M.Label>
          <Item icon={<FileText />} disabled={exports.busy} onSelect={exports.exportPdf}>
            PDF report
          </Item>
          <Item
            icon={<FileImage />}
            disabled={exports.busy}
            onSelect={() => exports.exportImage('png')}
          >
            PNG image
          </Item>
          <Item
            icon={<FileImage />}
            disabled={exports.busy}
            onSelect={() => exports.exportImage('svg')}
          >
            SVG image
          </Item>
          <Item icon={<Download />} onSelect={file.exportJson}>
            JSON file
          </Item>
          <Separator />
          <M.Label className="px-2 pt-1.5 pb-1 text-xs font-medium text-muted">
            Recent projects
          </M.Label>
          {projects.isPending && <div className="px-2 py-1.5 text-xs text-muted">Loading…</div>}
          {recent.map((p) => {
            const current = p.projectId === projectId;
            return (
              <Item
                key={p.projectId}
                icon={current ? <Check className="text-accent" /> : <FolderOpen />}
                disabled={current}
                onSelect={() => void navigate(`/p/${p.projectId}`)}
                hint={current ? 'Current' : relativeTime(p.updatedAt)}
              >
                <span className="truncate" title={p.name}>
                  {p.name}
                </span>
              </Item>
            );
          })}
          <Item icon={<LayoutGrid />} onSelect={() => void navigate('/')}>
            All projects
          </Item>
          <Separator />
          <Item icon={<Plus />} onSelect={() => createProject('Untitled architecture', null)}>
            New blank project
          </Item>
          <Item icon={<Sparkles />} onSelect={() => createProject('Checkout API (sample)', 'I1')}>
            Copy the checkout sample
          </Item>
          {onDelete && (
            <>
              <Separator />
              <Item icon={<Trash2 />} danger onSelect={() => (afterClose.current = onDelete)}>
                Delete project
              </Item>
            </>
          )}
        </M.Content>
      </M.Portal>
    </M.Root>
  );
}

function Item({
  icon,
  hint,
  children,
  disabled,
  danger,
  onSelect,
}: {
  icon: ReactNode;
  danger?: boolean;
  hint?: string;
  children: ReactNode;
  disabled?: boolean;
  onSelect: () => void;
}) {
  return (
    <M.Item
      disabled={disabled}
      onSelect={onSelect}
      className={cn(
        'flex h-8 cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm text-text outline-none select-none data-[highlighted]:bg-tile-hover',
        danger && 'text-danger [&_span]:text-danger',
        'data-[disabled]:cursor-default data-[disabled]:text-muted',
      )}
    >
      <span className="flex shrink-0 text-muted [&_svg]:h-4 [&_svg]:w-4">{icon}</span>
      <span className="flex min-w-0 flex-1">{children}</span>
      {hint && <span className="shrink-0 text-xs text-muted">{hint}</span>}
    </M.Item>
  );
}

const Separator = () => <M.Separator className="my-1 h-px bg-line" />;
