import { CircleAlert, PlugZap } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link } from 'react-router';
import { useMe, useMeta, useReadyz } from '@/shared/api/queries';
import { relativeTime } from '@/shared/format';
import {
  AiConnectionDialog,
  Badge,
  Button,
  EnvBadge,
  Logo,
  Skeleton,
  UserMenu,
  cn,
} from '@/shared/ui';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';

// Account settings: who you are, whether AI is connected, and whether the system is healthy. The two checks
// used to sit on the home page; they are diagnostics, so they live here and the home page only warns when
// something is wrong.

const CHECK_LABEL: Record<string, string> = {
  db: 'Database',
  migrations: 'Migrations',
  bundles: 'Data bundles',
  jobRunner: 'Job runner',
  ledgerOpening: 'AI ledger',
};

function Section({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="text-base font-semibold">
        {title}
      </h2>
      <p className="mt-1 text-sm text-muted">{description}</p>
      <div className="mt-4 rounded-xl border border-line bg-surface">{children}</div>
    </section>
  );
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex items-center justify-between gap-4 border-b border-line px-4 py-3 last:border-0">
    <dt className="text-sm text-muted">{label}</dt>
    <dd className="min-w-0 text-right text-sm text-text">{children}</dd>
  </div>
);

export function AccountSettingsPage() {
  const { data: me } = useMe();
  const meta = useMeta().data;
  const readyz = useReadyz();
  const [aiOpen, setAiOpen] = useState(false);
  if (!me) return null;

  const checks = Object.entries(readyz.data?.checks ?? {});
  const failing = checks.filter(([, state]) => state !== 'ok');
  const live = meta?.aiMode === 'live';

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-20 border-b border-line bg-page/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4 sm:px-6">
          <Logo compact />
          <WorkspaceSwitcher />
          <div className="flex-1" />
          <EnvBadge />
          <UserMenu />
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-10 px-4 py-8 sm:px-6">
        <div>
          <Link to="/" className="text-sm text-muted underline-offset-4 hover:underline">
            ← All projects
          </Link>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight">Account settings</h1>
          <p className="mt-1 text-sm text-muted">
            {me.user.firstName} {me.user.lastName} · {me.user.email}
          </p>
        </div>

        <Section
          id="ai"
          title="AI connection"
          description="Whether AI is switched on and the provider answers. The test lists the provider's models; it makes no model call and costs nothing."
        >
          <dl>
            <Row label="Mode">
              {meta ? (
                live ? (
                  'Live provider'
                ) : (
                  'Simulated: recorded answers, no model is called'
                )
              ) : (
                <Skeleton className="ml-auto h-4 w-32" />
              )}
            </Row>
            {live && (
              <Row label="Models verified">
                <Badge tone={meta?.routesVerified ? 'healthy' : 'warning'}>
                  {meta?.routesVerified ? 'Verified' : 'Not verified'}
                </Badge>
              </Row>
            )}
            <Row label="AI levels available">
              {meta && meta.aiEfforts.length > 0 ? (
                <span className="flex flex-wrap justify-end gap-1">
                  {meta.aiEfforts.map((effort) => (
                    <Badge key={effort} className="capitalize">
                      {effort}
                    </Badge>
                  ))}
                </span>
              ) : (
                'None yet'
              )}
            </Row>
            <div className="px-4 py-3">
              <Button variant="outline" size="sm" onClick={() => setAiOpen(true)}>
                <PlugZap className="size-3.5" aria-hidden />
                Test connection
              </Button>
            </div>
          </dl>
        </Section>

        <Section
          id="system"
          title="System status"
          description="Whether the server, the database and its data are up, and the versions every number is computed from."
        >
          <dl>
            <Row label="Status">
              {readyz.data ? (
                <span className="inline-flex items-center gap-2">
                  <span
                    aria-hidden
                    className={cn(
                      'size-2.5 rounded-full',
                      failing.length === 0 ? 'bg-healthy' : 'bg-critical',
                    )}
                  />
                  {failing.length === 0 ? 'All systems operational' : 'Needs attention'}
                </span>
              ) : (
                <Skeleton className="ml-auto h-4 w-40" />
              )}
            </Row>
            {checks.length > 0 && (
              <Row label="Checks">
                <ul className="flex flex-wrap justify-end gap-1.5" aria-label="Readiness checks">
                  {checks.map(([name, state]) => (
                    <li key={name}>
                      <Badge tone={state === 'ok' ? 'healthy' : 'critical'}>
                        {CHECK_LABEL[name] ?? name}
                        {state !== 'ok' && ` · ${state}`}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </Row>
            )}
            {meta && (
              <>
                <Row label="Engine">
                  <span className="font-mono text-xs">{meta.versions.engine}</span>
                </Row>
                <Row label="Catalog">
                  <span className="font-mono text-xs">{meta.versions.catalog}</span>
                </Row>
                <Row label="Prices">
                  <span className="font-mono text-xs">{meta.versions.pricingSnapshot}</span>
                </Row>
                <Row label="Build">
                  <span className="font-mono text-xs">
                    {meta.build.sha.slice(0, 7)} · {relativeTime(meta.build.builtAt)}
                  </span>
                </Row>
              </>
            )}
          </dl>
        </Section>

        {failing.length > 0 && (
          <p role="alert" className="flex items-start gap-2 text-sm text-critical">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {failing.map(([name]) => CHECK_LABEL[name] ?? name).join(', ')} not ready. Ask whoever
            runs this server to check it.
          </p>
        )}
      </main>
      <AiConnectionDialog open={aiOpen} onOpenChange={setAiOpen} />
    </div>
  );
}
