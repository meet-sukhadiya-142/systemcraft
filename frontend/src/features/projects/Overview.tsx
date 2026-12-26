import type { AiProviderState, BudgetSummary } from '@systemcraft/domain';
import { CircleAlert, Clock, FolderKanban, KeyRound, PlugZap, Sparkles } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link } from 'react-router';
import { AI_PROVIDER_SETTINGS_PATH, aiProviderLabel } from '@/features/identity';
import { useBudget } from '@/features/jobs';
import {
  useAiProvider,
  useCheckProviderKey,
  useMe,
  useMeta,
  useProjects,
  useReadyz,
} from '@/shared/api/queries';
import { relativeTime } from '@/shared/format';
import { toast } from 'sonner';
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

/**
 * The AI card (D-50): what the workspace's new AI jobs use, with a direct way for owners and admins to set up
 * or test the workspace's own Crest or OpenAI key in Workspace settings.
 */
function AiCard({
  state,
  platformVerified,
  budget,
  onTest,
}: {
  state: AiProviderState;
  platformVerified: boolean | null;
  budget: BudgetSummary | undefined;
  onTest: () => void;
}) {
  const check = useCheckProviderKey();
  const me = useMe().data;
  const own = state.active !== 'platform';
  const key = own ? state.providers?.find((p) => p.provider === state.active)?.key : null;
  const live = state.mode === 'live';

  const testOwnKey = () => {
    if (!me || state.active === 'platform') return;
    check.mutate(
      { workspaceId: me.activeWorkspace.workspaceId, provider: state.active },
      {
        // A re-check always tests the key, so it always carries a check.
        onSuccess: ({ check: outcome }) =>
          outcome?.ok
            ? toast.success('Your AI key is configured and working', {
                description: 'You are ready to use the AI features.',
              })
            : toast.error('The AI key did not work', { description: outcome?.message }),
        onError: (error) => toast.error('The test could not run', { description: error.message }),
      },
    );
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-base font-semibold">
          {state.active !== 'platform'
            ? aiProviderLabel(state.active)
            : live
              ? 'Live provider'
              : 'Simulated'}
        </span>
        {own ? (
          <Badge tone={state.aiAvailable ? 'healthy' : 'critical'}>
            {state.aiAvailable ? 'Your key' : 'Key rejected'}
          </Badge>
        ) : (
          live && (
            <Badge tone={platformVerified ? 'healthy' : 'warning'}>
              {platformVerified ? 'Verified' : 'Not verified'}
            </Badge>
          )
        )}
      </div>
      <p className="text-sm text-muted">
        {own
          ? state.aiAvailable
            ? `This workspace's own key${key ? ` (••••${key.last4})` : ''} · ${state.efforts.length} of 4 AI levels available.`
            : 'AI jobs are refused until an owner or admin fixes the key.'
          : live
            ? state.efforts.length > 0
              ? `${state.efforts.length} of 4 AI levels available.`
              : 'No AI level is available yet.'
            : 'Recorded answers; no model is called and nothing is charged.'}
      </p>
      {!own && budget && (
        <dl className="flex flex-col gap-1.5">
          <Fact
            label="AI budget used"
            value={`${formatMoney(budget.spentMicroUsd + budget.reservedMicroUsd, 'short')} of ${formatMoney(budget.limitMicroUsd, 'short')}`}
          />
        </dl>
      )}
      <div className="mt-auto flex flex-wrap gap-2">
        {state.canManage && (
          <Button asChild variant={own ? 'outline' : 'primary'} size="sm">
            <Link to={AI_PROVIDER_SETTINGS_PATH}>
              <KeyRound className="size-3.5" aria-hidden />
              {own ? 'Manage AI key' : 'Set up your AI key'}
            </Link>
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={check.isPending}
          onClick={own ? testOwnKey : onTest}
        >
          <PlugZap className="size-3.5" aria-hidden />
          Test connection
        </Button>
      </div>
      {!state.canManage && !own && (
        <p className="text-xs text-subtle">
          A workspace owner or admin can connect a Crest or OpenAI key in Workspace settings.
        </p>
      )}
    </>
  );
}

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

  const provider = useAiProvider();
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
          {meta && (provider.data || provider.isError) ? (
            <AiCard
              // If the workspace's AI state cannot be read, the card still shows the platform's AI.
              state={
                provider.data ?? {
                  active: 'platform',
                  aiAvailable: true,
                  mode: meta.aiMode,
                  efforts: meta.aiEfforts,
                  canManage: false,
                }
              }
              platformVerified={verified}
              budget={budget}
              onTest={() => setAiOpen(true)}
            />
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
