import {
  type ArchitectureExport,
  type ProjectSummary,
  type SampleId,
  sanitiseLabel,
} from '@systemcraft/domain';
import {
  ArrowRight,
  Boxes,
  FilePlus2,
  FileUp,
  FolderOpen,
  Search,
  Sparkles,
  Users,
} from 'lucide-react';
import { type ChangeEvent, type FormEvent, type ReactNode, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import {
  type ProjectScope,
  useCreateProject,
  useImportProject,
  useMe,
  useProjects,
} from '@/shared/api/queries';
import { copyName, parseImport } from '@/shared/exportFile';
import { relativeTime } from '@/shared/format';
import { Tour } from '@/shared/tour';
import {
  Avatar,
  Badge,
  Button,
  Dialog,
  EmptyState,
  EnvBadge,
  Input,
  Logo,
  Skeleton,
  Spinner,
  UserMenu,
} from '@/shared/ui';
import { HOME_TOUR } from './tour';

/** The Appendix B samples (EDT-08): seeded documents with their own workloads and budgets. */
const MORE_SAMPLES: readonly { id: SampleId; title: string; body: string }[] = [
  {
    id: 'B3',
    title: 'Flash-sale checkout',
    body: '20k RPS peaks, a waiting room, a hot stock key and an order queue behind a payment limit.',
  },
  {
    id: 'B4',
    title: 'Booking marketplace',
    body: 'REST gateway, search, a booking saga and a hotel provider slower than its queue.',
  },
  {
    id: 'B5',
    title: 'Data pipeline',
    body: 'Device events on Kinesis plus 20,000 nightly files through Glue into Redshift.',
  },
  {
    id: 'B6',
    title: 'SaaS multitenancy',
    body: 'Cognito, tenant config, a usage stream and a scheduled billing job.',
  },
];

const SAMPLE_NAMES: Partial<Record<SampleId, string>> = {
  I1: 'Checkout API',
  ...Object.fromEntries(MORE_SAMPLES.map((s) => [s.id, s.title])),
};

/** Home (EDT-08): start a project, then the caller's own projects and those shared with them. */
export function ProjectsPage() {
  const { data: me } = useMe();
  const create = useCreateProject();
  const importer = useImportProject();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<null | 'blank' | 'import' | SampleId>(null);
  const [imported, setImported] = useState<ArchitectureExport | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [filter, setFilter] = useState('');
  const mine = useProjects('mine');
  const shared = useProjects('shared');
  const hasProjects = [mine.data, shared.data].some((data) => data?.pages[0]?.projects.length);

  const open = (kind: 'blank' | SampleId) => {
    setName(kind === 'blank' ? '' : `${SAMPLE_NAMES[kind] ?? kind} (sample)`);
    setDialog(kind);
  };

  const pickFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const parsed = parseImport(await file.text());
    if (!parsed.ok) {
      toast.error('Could not import the file', { description: parsed.reason });
      return;
    }
    setImported(parsed.file);
    setName(copyName(parsed.file.doc.name, '(imported)'));
    setDialog('import');
  };

  const pending = create.isPending || importer.isPending;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = sanitiseLabel(name);
    if (!trimmed || !dialog) return;
    if (dialog === 'import') {
      if (!imported) return;
      importer.mutate(
        { name: trimmed, file: imported },
        {
          onSuccess: ({ projectId }) => {
            setDialog(null);
            void navigate(`/p/${projectId}`);
          },
          onError: (error) =>
            toast.error('Could not import the file', { description: error.message }),
        },
      );
      return;
    }
    create.mutate(
      { name: trimmed, sample: dialog === 'blank' ? null : dialog },
      {
        onSuccess: ({ project }) => {
          setDialog(null);
          void navigate(`/p/${project.projectId}`);
        },
        onError: (error) =>
          toast.error('Could not create the project', { description: error.message }),
      },
    );
  };

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-20 border-b border-line bg-page/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:px-6">
          <Logo />
          <div className="flex-1" />
          <EnvBadge />
          <UserMenu tour="home" />
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        <section className="motion-safe:animate-[fade-up_240ms_ease-out]">
          <p className="text-sm font-medium text-muted">
            {me ? `Welcome, ${me.user.firstName}` : 'Welcome'}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
            Design it. See it computed.
          </h1>
          <p className="mt-2 max-w-2xl text-muted">
            Draw an architecture on the canvas and get health, latency, monthly cost and a verdict
            against your budget in real time, every number traceable to its source.
          </p>
        </section>

        <section aria-label="Start" className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <StartCard
            tour="new-project"
            icon={<FilePlus2 className="h-5 w-5" />}
            title="New blank project"
            body="Start from an empty canvas with a typical web-app workload as editable defaults."
            onClick={() => open('blank')}
          />
          <StartCard
            tour="sample"
            icon={<Sparkles className="h-5 w-5" />}
            title="Load the checkout sample"
            body="A checkout API: gateway, load balancer, 4 Fargate tasks, Redis and PostgreSQL."
            badge="Reference"
            onClick={() => open('I1')}
          />
          <StartCard
            icon={<FileUp className="h-5 w-5" />}
            title="Import a JSON file"
            body="Open a SystemCraft export as a new project with its origins and verified hashes."
            onClick={() => fileInput.current?.click()}
          />
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            className="hidden"
            aria-hidden
            tabIndex={-1}
            onChange={(event) => void pickFile(event)}
          />
        </section>

        <section aria-labelledby="more-samples" className="mt-6">
          <h2 id="more-samples" className="mb-3 text-sm font-medium text-muted">
            More samples
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {MORE_SAMPLES.map((sample) => (
              <button
                key={sample.id}
                type="button"
                onClick={() => open(sample.id)}
                className="group flex flex-col justify-start rounded-xl border border-line bg-surface p-4 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-panel"
              >
                <div className="flex items-center gap-2 text-sm font-semibold">
                  {sample.title}
                  <ArrowRight className="ml-auto h-3.5 w-3.5 text-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-accent" />
                </div>
                <p className="mt-1 text-xs text-muted">{sample.body}</p>
              </button>
            ))}
          </div>
        </section>

        <ProjectSection
          scope="mine"
          title="My projects"
          filter={filter}
          aside={
            hasProjects && (
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-subtle" />
                <Input
                  aria-label="Filter projects"
                  type="search"
                  placeholder="Filter by name"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  className="pl-9"
                />
              </div>
            )
          }
          empty={{
            icon: <FolderOpen className="h-6 w-6" />,
            title: 'No projects yet',
            body: 'Create a blank project or load the checkout sample to begin.',
          }}
        />
        <ProjectSection
          scope="shared"
          title="Shared with me"
          filter={filter}
          empty={{
            icon: <Users className="h-6 w-6" />,
            title: 'Nothing shared with you yet',
            body: 'When a teammate shares a project with you, it appears here.',
          }}
        />
      </main>

      <Dialog
        open={dialog !== null}
        onOpenChange={(next) => !next && setDialog(null)}
        title={
          dialog === 'blank' || dialog === null
            ? 'New blank project'
            : dialog === 'import'
              ? 'Import the architecture'
              : `Copy the ${SAMPLE_NAMES[dialog] ?? dialog} sample`
        }
        description="You can rename it later."
      >
        <form onSubmit={submit}>
          <label htmlFor="project-name" className="mb-1.5 block text-xs font-medium text-muted">
            Project name
          </label>
          <Input
            id="project-name"
            autoFocus
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Checkout API"
          />
          <div className="mt-1 text-right text-[11px] text-subtle">{[...name].length}/60</div>
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={!sanitiseLabel(name) || pending}>
              {pending ? <Spinner /> : dialog === 'import' ? 'Import' : 'Create'}
            </Button>
          </div>
        </form>
      </Dialog>
      <Tour id="home" steps={HOME_TOUR} ready={Boolean(me)} />
    </div>
  );
}

function ProjectSection({
  scope,
  title,
  filter,
  empty,
  aside,
}: {
  scope: ProjectScope;
  title: string;
  filter: string;
  empty: { icon: ReactNode; title: string; body: string };
  aside?: ReactNode;
}) {
  const projects = useProjects(scope);
  const list = useMemo(() => {
    const all = projects.data?.pages.flatMap((page) => page.projects) ?? [];
    const needle = filter.trim().toLowerCase();
    return needle ? all.filter((p) => p.name.toLowerCase().includes(needle)) : all;
  }, [projects.data, filter]);
  const loaded = projects.data?.pages.reduce((n, page) => n + page.projects.length, 0) ?? 0;
  const id = `projects-${scope}`;
  const filtering = Boolean(filter.trim()) && loaded > 0;

  return (
    <section aria-labelledby={id} className="mt-12" data-tour={`${scope}-projects`}>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h2 id={id} className="text-base font-semibold">
          {title}
        </h2>
        {projects.data && (
          <Badge>
            {loaded}
            {projects.hasNextPage ? '+' : ''}
          </Badge>
        )}
        {aside && <div className="ml-auto w-full sm:w-auto">{aside}</div>}
      </div>

      {projects.isPending ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-[74px]" />
          ))}
        </div>
      ) : projects.isError ? (
        <EmptyState
          title="Could not load projects"
          className="rounded-2xl border border-line"
          action={<Button onClick={() => void projects.refetch()}>Retry</Button>}
        >
          {projects.error.message}
        </EmptyState>
      ) : list.length === 0 && !projects.hasNextPage ? (
        <EmptyState
          icon={filtering ? <Search className="h-6 w-6" /> : empty.icon}
          title={filtering ? 'No matches' : empty.title}
          className="rounded-2xl border border-dashed border-line py-8"
        >
          {filtering ? 'No project name here contains that text.' : empty.body}
        </EmptyState>
      ) : (
        <>
          {list.length > 0 ? (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {list.map((project) => (
                <ProjectCard key={project.projectId} project={project} />
              ))}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-muted">
              No loaded project matches. Older projects may still match.
            </p>
          )}
          {projects.hasNextPage && (
            <div className="mt-6 flex justify-center">
              <Button
                variant="secondary"
                onClick={() => void projects.fetchNextPage()}
                disabled={projects.isFetchingNextPage}
              >
                {projects.isFetchingNextPage ? <Spinner /> : 'Show older projects'}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function StartCard({
  tour,
  icon,
  title,
  body,
  badge,
  onClick,
}: {
  tour?: string;
  icon: ReactNode;
  title: string;
  body: string;
  badge?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-tour={tour}
      onClick={onClick}
      className="group flex items-start gap-4 rounded-2xl border border-line bg-surface p-5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-panel"
    >
      <div className="rounded-xl border border-line bg-tile p-2.5 text-accent transition-colors group-hover:border-accent/40">
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 font-semibold">
          {title}
          {badge && <Badge tone="accent">{badge}</Badge>}
        </div>
        <p className="mt-1 text-sm text-muted">{body}</p>
      </div>
      <ArrowRight className="mt-1 h-4 w-4 text-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-accent" />
    </button>
  );
}

function ProjectCard({ project }: { project: ProjectSummary }) {
  const shared = project.role !== 'owner';
  const owner = `${project.owner.firstName} ${project.owner.lastName}`;
  return (
    <li>
      <Link
        to={`/p/${project.projectId}`}
        className="group flex w-full items-center gap-3 rounded-xl border border-line bg-surface p-4 text-left transition-all duration-150 hover:border-line-strong hover:bg-tile"
      >
        {shared ? (
          <Avatar
            first={project.owner.firstName}
            last={project.owner.lastName}
            seed={project.owner.userId}
          />
        ) : (
          <div className="rounded-lg bg-tile p-2 text-muted group-hover:text-accent">
            <Boxes className="h-4 w-4" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium" title={project.name}>
            {project.name}
          </div>
          <div className="mt-0.5 truncate text-xs text-subtle">
            {shared ? `${owner} · ` : ''}Edited {relativeTime(project.updatedAt)}
          </div>
        </div>
        {shared ? (
          <Badge tone={project.role === 'editor' ? 'accent' : 'neutral'}>
            {project.role === 'editor' ? 'Can edit' : 'View only'}
          </Badge>
        ) : (
          <ArrowRight className="h-4 w-4 text-subtle opacity-0 transition-opacity group-hover:opacity-100" />
        )}
      </Link>
    </li>
  );
}
