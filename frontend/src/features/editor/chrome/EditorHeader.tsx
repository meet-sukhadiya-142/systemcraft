import { ChevronLeft, Command, History, Keyboard, Redo2, Undo2 } from 'lucide-react';
import { type Role, codePointLength, sanitiseLabel } from '@systemcraft/domain';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { useStore } from 'zustand';
import { AssistantButton } from '@/features/ai';
import { JobsButton } from '@/features/jobs';
import { useRenameProject } from '@/shared/api/queries';
import { Button, EnvBadge, Kbd, Logo, Tooltip, UserMenu, cn } from '@/shared/ui';
import { redo, undo, useEditor } from '../model/store';
import { useView } from '../model/view';
import { flush } from '../sync/autosave';
import { ProjectMenu } from './ProjectMenu';
import { SaveStatus } from './SaveStatus';
import { ShareButton } from './ShareDialog';

/** Signing out from the editor saves pending edits first; a failed save keeps the user signed in. */
const saveBeforeSignOut = async () => {
  await flush();
  const s = useEditor.getState();
  return s.rev === s.savedRev;
};

const MOD =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
export const modKey = MOD;

export function EditorHeader({
  projectId,
  name,
  role,
}: {
  projectId: string;
  name: string;
  role: Role;
}) {
  const readOnly = role === 'viewer';
  // Replays run against the saved head, which autosave keeps current.
  const headVersionId = useEditor((s) => s.headVersionId);
  const canUndo = useStore(useEditor.temporal, (s) => s.pastStates.length > 0);
  const canRedo = useStore(useEditor.temporal, (s) => s.futureStates.length > 0);
  const setView = useView((s) => s.set);
  const nameRef = useRef<HTMLInputElement>(null);

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-surface px-3">
      <Tooltip content="All projects">
        <Button asChild variant="ghost" size="icon" aria-label="Back to all projects">
          <Link to="/">
            <ChevronLeft className="h-4 w-4" />
          </Link>
        </Button>
      </Tooltip>
      <div className="hidden items-center gap-2 sm:flex">
        <Logo compact />
        <span className="text-subtle" aria-hidden>
          /
        </span>
      </div>
      <div className="flex min-w-0 items-center">
        <ProjectName projectId={projectId} name={name} inputRef={nameRef} readOnly={readOnly} />
        <ProjectMenu
          projectId={projectId}
          name={name}
          canRename={!readOnly}
          onRename={() => {
            nameRef.current?.focus();
            nameRef.current?.select();
          }}
        />
      </div>
      <SaveStatus className="hidden shrink-0 sm:flex" />

      <div className="ml-auto flex shrink-0 items-center gap-1">
        {!readOnly && (
          <>
            <Tooltip
              content={
                <span className="flex items-center gap-1.5">
                  Undo <Kbd>{MOD}</Kbd>
                  <Kbd>Z</Kbd>
                </span>
              }
            >
              <Button
                variant="ghost"
                size="icon"
                aria-label="Undo"
                disabled={!canUndo}
                onClick={undo}
              >
                <Undo2 className="h-4 w-4" />
              </Button>
            </Tooltip>
            <Tooltip
              content={
                <span className="flex items-center gap-1.5">
                  Redo <Kbd>{MOD}</Kbd>
                  <Kbd>⇧</Kbd>
                  <Kbd>Z</Kbd>
                </span>
              }
            >
              <Button
                variant="ghost"
                size="icon"
                aria-label="Redo"
                disabled={!canRedo}
                onClick={redo}
              >
                <Redo2 className="h-4 w-4" />
              </Button>
            </Tooltip>
            <span className="mx-1 hidden h-5 w-px bg-line sm:block" aria-hidden />
          </>
        )}
        <Tooltip
          content={
            <span className="flex items-center gap-1.5">
              Command palette <Kbd>{MOD}</Kbd>
              <Kbd>K</Kbd>
            </span>
          }
        >
          <Button
            variant="ghost"
            size="icon"
            aria-label="Command palette"
            className="hidden sm:inline-flex"
            onClick={() => setView({ commandOpen: true })}
          >
            <Command className="h-4 w-4" />
          </Button>
        </Tooltip>
        <Tooltip content="Version history">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Version history"
            className="hidden sm:inline-flex"
            onClick={() => setView({ historyOpen: true })}
          >
            <History className="h-4 w-4" />
          </Button>
        </Tooltip>
        <Tooltip
          content={
            <span className="flex items-center gap-1.5">
              Keyboard shortcuts <Kbd>?</Kbd>
            </span>
          }
        >
          <Button
            variant="ghost"
            size="icon"
            aria-label="Keyboard shortcuts"
            className="hidden sm:inline-flex"
            onClick={() => setView({ shortcutsOpen: true })}
          >
            <Keyboard className="h-4 w-4" />
          </Button>
        </Tooltip>
        <span className="hidden md:contents">
          <EnvBadge />
        </span>
        <span className="mx-1 h-5 w-px bg-line" aria-hidden />
        <AssistantButton />
        <JobsButton projectId={projectId} versionId={headVersionId} readOnly={readOnly} />
        <ShareButton projectId={projectId} name={name} role={role} />
        <UserMenu tour="editor" beforeSignOut={saveBeforeSignOut} />
      </div>
    </header>
  );
}

function ProjectName({
  projectId,
  name,
  inputRef,
  readOnly,
}: {
  projectId: string;
  name: string;
  inputRef: RefObject<HTMLInputElement | null>;
  readOnly: boolean;
}) {
  const rename = useRenameProject();
  const [text, setText] = useState(name);
  const cancelled = useRef(false);
  useEffect(() => setText(name), [name]);

  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }
    const next = sanitiseLabel(text);
    if (!next || codePointLength(next) > 60) {
      setText(name);
      return;
    }
    if (next === name) return;
    rename.mutate(
      { id: projectId, name: next },
      {
        onSuccess: () => toast.success('Project renamed'),
        onError: (error) => {
          setText(name);
          toast.error('Could not rename the project', { description: error.message });
        },
      },
    );
  };

  const length = codePointLength(sanitiseLabel(text));
  const problem =
    text !== name &&
    (length === 0 ? 'A name is required' : length > 60 ? `${length}/60 characters` : null);
  return (
    <span className="relative flex min-w-0">
      <input
        ref={inputRef}
        value={text}
        readOnly={readOnly}
        aria-label="Project name"
        title={text}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${projectId}-name-error` : undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            // The blur below runs before React applies setText, so commit() must skip this once.
            cancelled.current = true;
            setText(name);
            e.currentTarget.blur();
          }
        }}
        style={{ width: `${Math.min(36, Math.max(8, [...text].length + 2))}ch` }}
        className={cn(
          'h-8 min-w-0 truncate rounded-md border border-transparent bg-transparent px-2 text-sm font-semibold text-text outline-none',
          !readOnly && 'hover:border-line focus:border-accent focus:bg-tile',
          rename.isPending && 'opacity-60',
          problem && 'border-critical focus:border-critical',
        )}
      />
      {problem && (
        <span
          id={`${projectId}-name-error`}
          role="alert"
          className="absolute top-full left-2 z-20 mt-1 rounded-md border border-critical/40 bg-surface px-2 py-1 text-[11px] whitespace-nowrap text-critical shadow-panel"
        >
          {problem}. Names are 1–60 characters; Esc restores the old name.
        </span>
      )}
    </span>
  );
}
