import { sanitiseLabel } from '@systemcraft/domain';
import { FolderOpen, FolderPlus } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { errorMessage } from '../api/client';
import { useCreateProject, useProjectsList } from '../api/queries';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';

const DEFAULT_PROJECT_NAME = 'Untitled project';

/** The start screen: the caller's projects, newest first, and "New blank project" (CONTRACTS §5.4). */
export function StartPage() {
  const projects = useProjectsList();
  const create = useCreateProject();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const nameId = useId();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const created = await create.mutateAsync({
      name: sanitiseLabel(name) || DEFAULT_PROJECT_NAME,
      sample: null,
    });
    await navigate(`/p/${created.project.projectId}`);
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 overflow-y-auto p-6">
      <section aria-labelledby="new-project" className="flex flex-col gap-3">
        <h1 id="new-project" className="text-xl font-semibold">
          New project
        </h1>
        <form
          onSubmit={(event) => void submit(event).catch(() => undefined)}
          className="flex flex-wrap items-end gap-3"
        >
          <div className="flex min-w-64 flex-1 flex-col gap-2">
            <Label htmlFor={nameId}>Name</Label>
            <Input
              id={nameId}
              value={name}
              maxLength={60}
              placeholder={DEFAULT_PROJECT_NAME}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <Button type="submit" disabled={create.isPending}>
            <FolderPlus aria-hidden />
            {create.isPending ? 'Creating…' : 'Create blank project'}
          </Button>
        </form>
        {create.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage(create.error)}
          </p>
        ) : null}
      </section>

      <section aria-labelledby="your-projects" className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <h2 id="your-projects" className="text-lg font-semibold">
            Your projects
          </h2>
          <Button variant="ghost" size="sm" onClick={() => void projects.refetch()}>
            Refresh
          </Button>
        </div>
        {projects.isPending ? (
          <p role="status" className="text-sm text-muted-foreground">
            Loading projects…
          </p>
        ) : projects.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage(projects.error)}
          </p>
        ) : projects.projects.length === 0 ? (
          <p className="text-sm text-muted-foreground">No projects yet.</p>
        ) : (
          <ul className="divide-y rounded-lg border" aria-label="Projects">
            {projects.projects.map((project) => (
              <li key={project.projectId}>
                <Link
                  to={`/p/${project.projectId}`}
                  className="flex items-center gap-3 px-4 py-3 hover:bg-accent"
                >
                  <FolderOpen aria-hidden className="size-4 text-muted-foreground" />
                  <span className="font-medium">{project.name}</span>
                  <time
                    dateTime={project.updatedAt}
                    className="ml-auto text-xs text-muted-foreground"
                  >
                    updated {new Date(project.updatedAt).toLocaleString()}
                  </time>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {projects.hasNextPage ? (
          <Button
            variant="outline"
            className="self-start"
            disabled={projects.isFetchingNextPage}
            onClick={() => void projects.fetchNextPage()}
          >
            {projects.isFetchingNextPage ? 'Loading…' : 'Load more'}
          </Button>
        ) : null}
      </section>
    </div>
  );
}
