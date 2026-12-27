import type { AiProviderState } from '@systemcraft/domain';
import { CircleAlert, KeyRound, PlugZap, Sparkles } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link } from 'react-router';
import { AI_PROVIDER_SETTINGS_PATH, aiProviderLabel } from '@/features/identity';
import {
  useAiProvider,
  useCheckProviderKey,
  useMe,
  useMeta,
  useReadyz,
} from '@/shared/api/queries';
import { toast } from 'sonner';
import { AiConnectionDialog, Badge, Button, Skeleton, Spinner, cn } from '@/shared/ui';

// The home page overview: the AI state, in one strip. The workspace name and the project count are already in
// the header and the project list, so they are not repeated here. System status and versions live in Account
// settings; a banner appears only when a readiness check fails.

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

/**
 * The AI card (D-50): what the workspace's new AI jobs use, with a direct way for owners and admins to set up
 * or test the workspace's own Crest or OpenAI key in Workspace settings.
 */
function AiCard({
  state,
  platformVerified,
  onTest,
}: {
  state: AiProviderState;
  platformVerified: boolean | null;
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
    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-8">
      <div className="flex min-w-0 flex-col gap-1.5">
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
        {!state.canManage && !own && (
          <p className="text-xs text-subtle">
            A workspace owner or admin can connect a Crest or OpenAI key in Workspace settings.
          </p>
        )}
      </div>
      {/* One filled button for the step to take next, one quiet one for the other. */}
      <div className="flex shrink-0 flex-wrap items-center gap-2.5">
        {state.canManage && (
          <Button asChild variant={own ? 'secondary' : 'primary'}>
            <Link to={AI_PROVIDER_SETTINGS_PATH}>
              <KeyRound className="size-4" aria-hidden />
              {own ? 'Manage AI key' : 'Set up your AI key'}
            </Link>
          </Button>
        )}
        <Button
          variant={own || !state.canManage ? 'primary' : 'secondary'}
          disabled={check.isPending}
          onClick={own ? testOwnKey : onTest}
        >
          {check.isPending ? <Spinner /> : <PlugZap className="size-4" aria-hidden />}
          Test connection
        </Button>
      </div>
    </div>
  );
}

export function Overview() {
  const meta = useMeta().data;
  const readyz = useReadyz();
  const [aiOpen, setAiOpen] = useState(false);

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
      <section aria-label="Overview" className="mt-8 motion-safe:animate-[fade-up_240ms_ease-out]">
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
              onTest={() => setAiOpen(true)}
            />
          ) : (
            <Skeleton className="h-16" />
          )}
        </Card>

        <AiConnectionDialog open={aiOpen} onOpenChange={setAiOpen} />
      </section>
    </>
  );
}
