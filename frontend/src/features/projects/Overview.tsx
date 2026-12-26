import { CircleAlert, Clock, FolderKanban, PlugZap, Sparkles } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link } from 'react-router';
import { useBudget } from '@/features/jobs';
import { useMe, useMeta, useProjects, useReadyz } from '@/shared/api/queries';
import { relativeTime } from '@/shared/format';
import { AiConnectionDialog, Badge, Button, Skeleton, cn, formatMoney } from '@/shared/ui';

// The home page overview: the workspace, the AI state and the recently edited projects. System status and
// versions live in Account settings; here a banner appears only when a readiness check fails. Every figure
// comes from an existing endpoint (`/api/me`, `/api/projects`, `/readyz`, `/api/meta`, `/api/budget`).

const CHECK_LABEL: Record<string, string> = {
  db: 'Database',
  migrations: 'Migrations',
  bundles: 'Data bundles',
  jobRunner: 'Job runner',
  ledgerOpening: 'AI ledger',
};

function Card({
  icon,
  title,
  children,
  className,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label={title}
      className={cn('flex flex-col gap-3 rounded-xl border border-line bg-surface p-4', className)}
    >
      <h3 className="flex items-center gap-2 text-sm font-medium text-muted [&_svg]:size-4">
        {icon}
        {title}
      </h3>
      {children}
    </section>
  );
}

const Fact = ({ label, value }: { label: string; value: ReactNode }) => (
  <div className="flex items-baseline justify-between gap-3 text-sm">
    <dt className="text-muted">{label}</dt>
    <dd className="min-w-0 truncate text-right font-mono text-xs text-text">{value}</dd>
  </div>
);

export function Overview() {
  const { data: me } = useMe();
  const meta = useMeta().data;
  const readyz = useReadyz();
  const projects = useProjects();
  const budget = useBudget().data;
  const [aiOpen, setAiOpen] = useState(false);

  const loaded = projects.data?.pages.flatMap((p) => p.projects) ?? [];
  const more = Boolean(projects.data?.pages.at(-1)?.next);
  const recent = loaded.slice(0, 3);

  const checks = Object.entries(readyz.data?.checks ?? {});
  const failing = checks.filter(([, state]) => state !== 'ok');
  const up = readyz.data ? failing.length === 0 : null;

  const live = meta?.aiMode === 'live';
  const verified = meta?.routesVerified ?? null;

  return (
    <>
      {up === false && (
        <Link
          to="/settings/account"
          role="alert"
          className="mt-8 flex items-center gap-2 rounded-xl border border-critical/40 bg-critical/10 px-4 py-3 text-sm text-critical hover:bg-critical/15"
        >
          <CircleAlert className="size-4 shrink-0" aria-hidden />
          {failing.map(([name]) => CHECK_LABEL[name] ?? name).join(', ')} not ready. Some features
          may not work; see system status.
        </Link>
      )}
      <section
        aria-label="Overview"
        className="mt-8 grid gap-4 motion-safe:animate-[fade-up_240ms_ease-out] sm:grid-cols-2 lg:grid-cols-3"
      >
        <Card icon={<FolderKanban />} title="Workspace">
          {me ? (
            <>
              <div className="flex items-center gap-2">
                <span
                  className="min-w-0 truncate text-base font-semibold"
                  title={me.activeWorkspace.name}
                >
                  {me.activeWorkspace.name}
                </span>
                <Badge className="capitalize">{me.activeWorkspace.role}</Badge>
              </div>
              <dl className="flex flex-col gap-1.5">
                <Fact
                  label="Projects"
                  value={projects.isPending ? '…' : `${loaded.length}${more ? '+' : ''}`}
                />
              </dl>
            </>
          ) : (
            <Skeleton className="h-16" />
          )}
        </Card>

        <Card icon={<Sparkles />} title="AI">
          {meta ? (
            <>
              <div className="flex items-center gap-2">
                <span className="text-base font-semibold">
                  {live ? 'Live provider' : 'Simulated'}
                </span>
                {live && (
                  <Badge tone={verified ? 'healthy' : 'warning'}>
                    {verified ? 'Verified' : 'Not verified'}
                  </Badge>
                )}
              </div>
              <p className="text-sm text-muted">
                {live
                  ? meta.aiEfforts.length > 0
                    ? `${meta.aiEfforts.length} of 4 AI levels available.`
                    : 'No AI level is available yet.'
                  : 'Recorded answers; no model is called and nothing is charged.'}
              </p>
              {budget && (
                <dl className="flex flex-col gap-1.5">
                  <Fact
                    label="AI budget used"
                    value={`${formatMoney(budget.spentMicroUsd + budget.reservedMicroUsd, 'short')} of ${formatMoney(budget.limitMicroUsd, 'short')}`}
                  />
                </dl>
              )}
              <Button
                variant="outline"
                size="sm"
                className="mt-auto self-start"
                onClick={() => setAiOpen(true)}
              >
                <PlugZap className="size-3.5" aria-hidden />
                Test connection
              </Button>
            </>
          ) : (
            <Skeleton className="h-16" />
          )}
        </Card>

        <Card icon={<Clock />} title="Recently edited">
          {projects.isPending ? (
            <Skeleton className="h-16" />
          ) : recent.length === 0 ? (
            <p className="text-sm text-muted">Projects you edit appear here.</p>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {recent.map((p) => (
                <li key={p.projectId}>
                  <Link
                    to={`/p/${p.projectId}`}
                    className="-mx-2 flex items-baseline justify-between gap-3 rounded-md px-2 py-1.5 text-sm outline-none hover:bg-tile-hover focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <span className="min-w-0 truncate text-text" title={p.name}>
                      {p.name}
                    </span>
                    <span className="shrink-0 text-xs text-muted">{relativeTime(p.updatedAt)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <AiConnectionDialog open={aiOpen} onOpenChange={setAiOpen} />
      </section>
    </>
  );
}
