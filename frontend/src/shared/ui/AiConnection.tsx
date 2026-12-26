import type { AiCheck, AiProviderId } from '@systemcraft/domain';
import { CircleAlert, CircleCheck, PlugZap } from 'lucide-react';
import {
  useAiCheck,
  useAiProvider,
  useCheckProviderKey,
  useMe,
  useMeta,
} from '@/shared/api/queries';
import { relativeTime } from '@/shared/format';
import { Button } from './button';
import { Badge, Spinner } from './misc';
import { Dialog } from './overlay';

// "Test connection": is the AI on, and does the provider answer? The test lists the provider's models, which
// is free and makes no model call. It shows counts and a fixed hint, never the endpoint or the key. A workspace
// on its own key (D-50) shows and tests that key, not the platform's AI.

const PROVIDER_LABEL: Record<AiProviderId, string> = {
  openai: 'OpenAI',
  crest: 'Crest LLM gateway',
};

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
  const me = useMe().data;
  const state = useAiProvider().data;
  const platformCheck = useAiCheck();
  const keyCheck = useCheckProviderKey();

  // The workspace's own key, when it is the active choice.
  const ownProvider = state && state.active !== 'platform' ? state.active : null;
  const ownKey = ownProvider
    ? (state?.providers?.find((p) => p.provider === ownProvider)?.key ?? null)
    : null;
  const canTest = !ownProvider || Boolean(state?.canManage);
  const check = ownProvider ? keyCheck : platformCheck;
  const result: AiCheck | null | undefined = ownProvider
    ? keyCheck.data?.check
    : platformCheck.data;

  const live = ownProvider ? true : meta?.aiMode === 'live';
  const verified = result
    ? result.routesVerified
    : ownProvider
      ? ownKey
        ? ownKey.status === 'valid'
        : null
      : (meta?.routesVerified ?? null);
  const efforts = result
    ? result.efforts
    : ownProvider
      ? (state?.efforts ?? [])
      : (meta?.aiEfforts ?? []);
  const rejected = ownProvider ? state?.aiAvailable === false : false;
  const untested = ownKey?.status === 'unchecked';

  const tone = !meta
    ? 'neutral'
    : !live
      ? 'info'
      : rejected || (result && !result.ok)
        ? 'critical'
        : verified
          ? 'healthy'
          : untested
            ? 'info'
            : 'warning';
  const headline = !meta
    ? 'Checking…'
    : !live
      ? 'Simulated AI'
      : rejected
        ? 'Key rejected'
        : result && !result.ok
          ? 'Not reachable'
          : verified
            ? 'Connected'
            : untested
              ? 'Saved, not tested'
              : 'Not verified yet';
  const runTest = () => {
    if (ownProvider) {
      if (me)
        keyCheck.mutate({ workspaceId: me.activeWorkspace.workspaceId, provider: ownProvider });
    } else {
      platformCheck.mutate();
    }
  };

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
          {ownProvider
            ? `Live: ${PROVIDER_LABEL[ownProvider]} (this workspace’s key${ownKey ? ` ••••${ownKey.last4}` : ''})`
            : live
              ? 'Live provider'
              : 'Simulated: recorded answers, no model is called'}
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

      {!canTest && (
        <p className="mt-4 text-xs text-muted">
          Only a workspace owner or admin can test the workspace’s key.
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={() => onOpenChange(false)}>
          Close
        </Button>
        <Button variant="primary" disabled={check.isPending || !canTest} onClick={runTest}>
          {check.isPending ? <Spinner /> : <PlugZap className="size-4" aria-hidden />}
          {result ? 'Test again' : 'Test connection'}
        </Button>
      </div>
    </Dialog>
  );
}
