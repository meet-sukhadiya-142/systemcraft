import { Link, useParams } from 'react-router';
import { errorMessage } from '../api/client';
import { useProject } from '../api/queries';

/** The project route. The editor (store, canvas, palette and inspector) mounts here from E2-D1-02 on. */
export function ProjectPage() {
  const { projectId = '' } = useParams();
  const project = useProject(projectId);
  return (
    <div className="flex flex-col gap-2 p-6">
      <Link to="/" className="text-sm hover:underline">
        ← All projects
      </Link>
      {project.isPending ? (
        <p role="status">Opening the project…</p>
      ) : project.isError ? (
        <p role="alert" className="text-destructive">
          {errorMessage(project.error)}
        </p>
      ) : (
        <h1 className="text-xl font-semibold">{project.data.project.name}</h1>
      )}
    </div>
  );
}
