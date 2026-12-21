import { Link, useParams } from 'react-router';
import { Canvas } from '../canvas/Canvas';
import { Inspector } from '../inspector/Inspector';
import { Palette } from '../palette/Palette';
import { useProjectStore } from '../store/projectStore';
import { useUndoShortcuts } from '../store/useUndoShortcuts';
import { ProjectHeader } from './ProjectHeader';
import { useLeaveGuard, useOpenProject } from './useProjectSession';

/** The editor: the project's head opened into the store, with the palette, canvas and inspector. */
export function ProjectPage() {
  const { projectId = '' } = useParams();
  useOpenProject(projectId);
  const leave = useLeaveGuard();
  useUndoShortcuts();
  const status = useProjectStore((state) => state.sync.status);
  const loadError = useProjectStore((state) => state.sync.loadError);
  const ready = useProjectStore(
    (state) => state.sync.projectId === projectId && state.sync.status === 'ready',
  );

  if (status === 'error') {
    return (
      <div className="flex flex-col gap-2 p-6">
        <p role="alert" className="text-destructive">
          {loadError}
        </p>
        <Link to="/" className="text-sm hover:underline">
          ← All projects
        </Link>
      </div>
    );
  }
  if (!ready) {
    return (
      <p role="status" className="p-6 text-sm text-muted-foreground">
        Opening the project…
      </p>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ProjectHeader leave={leave} />
      <div className="flex min-h-0 flex-1">
        <Palette />
        <Canvas />
        <Inspector />
      </div>
    </div>
  );
}
