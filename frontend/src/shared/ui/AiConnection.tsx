import type { AiCheck } from '@systemcraft/domain';
import { CircleAlert, CircleCheck, PlugZap } from 'lucide-react';
import { useAiCheck, useMeta } from '@/shared/api/queries';
import { relativeTime } from '@/shared/format';
import { Button } from './button';
import { Badge, Spinner } from './misc';
import { Dialog } from './overlay';

// "Test connection": is the AI on, and does the provider answer? The test lists the provider's models, which
// is free and makes no model call. It shows counts and a fixed hint, never the endpoint or the key.

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="min-w-0 text-right text-sm text-text">{children}</dd>
    </div>
  );
}

export function AiConnectionDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const meta = useMeta().data;
  const check = useAiCheck();
  const result: AiCheck | undefined = check.data;
  const live = meta?.aiMode === 'live';
  const verified = result ? result.routesVerified : (meta?.routesVerified ?? null);
  const efforts = result ? result.efforts : (meta?.aiEfforts ?? []);

  const tone = !meta
    ? 'neutral'
    : !live
      ? 'info'
      : result && !result.ok
        ? 'critical'
        : verified
          ? 'healthy'
          : 'warning';
  const headline = !meta
    ? 'Checking…'
    : !live
      ? 'Simulated AI'
      : result && !result.ok
        ? 'Not reachable'
        : verified
          ? 'Connected'
          : 'Not verified yet';

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="AI connection"
      description="Check that AI is switched on and that the provider answers. The test lists the provider's models; it makes no model call and costs nothing."
    >
      <dl className="divide-y divide-line rounded-xl border border-line bg-tile/40 px-4">
        <Row label="Status">
          <Badge tone={tone}>{headline}</Badge>
        </Row>
        <Row label="Mode">
          {live ? 'Live provider' : 'Simulated: recorded answers, no model is called'}
        </Row>
        {live && (
          <Row label="Models verified">
            {verified === null
              ? '—'
              : verified
                ? 'Every routed model is listed'
                : 'Some are missing'}
          </Row>
        )}
        <Row label="AI levels available">
          {efforts.length > 0 ? (
            <span className="flex flex-wrap justify-end gap-1">
              {efforts.map((e) => (
                <Badge key={e} className="capitalize">
                  {e}
                </Badge>
              ))}
            </span>
          ) : (
            'None yet'
          )}
        </Row>
        {result?.latencyMs != null && <Row label="Response time">{result.latencyMs} ms</Row>}
        {result?.modelsListed != null && <Row label="Models listed">{result.modelsListed}</Row>}
      </dl>

      {result && (
        <p
          role="status"
          className={
            result.ok
              ? 'mt-4 flex items-start gap-2 text-sm text-muted'
              : 'mt-4 flex items-start gap-2 text-sm text-critical'
          }
        >
          {result.ok ? (
            <CircleCheck className="mt-0.5 size-4 shrink-0 text-healthy" aria-hidden />
          ) : (
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          )}
          <span>
            {result.message}{' '}
            <span className="text-subtle">Tested {relativeTime(result.checkedAt)}.</span>
          </span>
        </p>
      )}
      {check.isError && (
        <p role="alert" className="mt-4 flex items-start gap-2 text-sm text-critical">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          The test could not run: {check.error.message}
        </p>
      )}

      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={() => onOpenChange(false)}>
          Close
        </Button>
        <Button variant="primary" disabled={check.isPending} onClick={() => check.mutate()}>
          {check.isPending ? <Spinner /> : <PlugZap className="size-4" aria-hidden />}
          {result ? 'Test again' : 'Test connection'}
        </Button>
      </div>
    </Dialog>
  );
}
