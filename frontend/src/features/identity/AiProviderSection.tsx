import {
  type AiCheck,
  type AiProviderId,
  type AiProviderState,
  type ProviderKeySummary,
  saveProviderKeyRequestSchema,
} from '@systemcraft/domain';
import { CircleAlert, CircleCheck, Info, KeyRound, PlugZap, Save, Trash2 } from 'lucide-react';
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { toast } from 'sonner';
import {
  useAiProvider,
  useCheckProviderKey,
  useRemoveProviderKey,
  useSaveProviderKey,
  useSetAiProvider,
} from '@/shared/api/queries';
import { relativeTime } from '@/shared/format';
import {
  Badge,
  Button,
  cn,
  Input,
  Select,
  type SelectOption,
  Skeleton,
  Spinner,
} from '@/shared/ui';

// Module 09 KEY-04 (D-44 as built under D-50): the workspace's AI provider on /settings/workspace#ai-provider.
// Owners and admins pick a provider from one dropdown and paste its key, then "Save" (stored untested) or
// "Save & test" (checked against the provider's free model list first). A banner says when AI is ready. The key
// field is cleared after every attempt and the key never reaches browser storage. Members see which AI is in use.

export const AI_PROVIDER_ANCHOR = 'ai-provider';
/** Where the home page sends owners and admins to set up the workspace's key. */
export const AI_PROVIDER_SETTINGS_PATH = `/settings/workspace#${AI_PROVIDER_ANCHOR}`;

const PROVIDER: Record<AiProviderId, { label: string; description: string; placeholder: string }> =
  {
    openai: {
      label: 'OpenAI',
      description:
        'Your OpenAI API key (platform.openai.com → API keys). Calls are billed to that account.',
      placeholder: 'sk-…',
    },
    crest: {
      label: 'Crest LLM gateway',
      description:
        'The key from the Crest hackathon invitation. Calls go through the organisers’ gateway, which answers only on approved machines (the Crest VM over the VPN).',
      placeholder: 'Your Crest gateway key',
    },
  };

export const aiProviderLabel = (provider: AiProviderId) => PROVIDER[provider].label;

/** One line for what the workspace's new AI jobs use. */
export function activeLabel(state: AiProviderState): string {
  if (state.active === 'platform') {
    return state.mode === 'live' ? 'The platform’s AI provider' : 'Simulated AI (recorded answers)';
  }
  return `${PROVIDER[state.active].label} (this workspace’s key)`;
}

type Tone = 'ready' | 'info' | 'problem' | 'neutral';

const BANNER: Record<Tone, string> = {
  ready: 'border-healthy/40 bg-healthy/10',
  info: 'border-info/40 bg-info/10',
  problem: 'border-critical/40 bg-critical/10',
  neutral: 'border-line bg-tile/40',
};

/** The banner at the top: is AI ready, and on which key? */
function bannerOf(state: AiProviderState): { tone: Tone; title: string; body: string } {
  if (state.active === 'platform') {
    return {
      tone: 'neutral',
      title: `New AI jobs use: ${activeLabel(state)}`,
      body:
        state.mode === 'live'
          ? `${state.efforts.length} of 4 AI levels available.`
          : 'Recorded answers: no model is called. Add your own key below to use live AI.',
    };
  }
  const label = PROVIDER[state.active].label;
  const key = state.providers?.find((p) => p.provider === state.active)?.key ?? null;
  const last4 = key ? ` (••••${key.last4})` : '';
  if (!state.aiAvailable || key?.status === 'invalid') {
    return {
      tone: 'problem',
      title: `The ${label} key was rejected`,
      body: state.providers
        ? 'AI jobs are refused until the key is replaced. Paste a current key below and choose Save & test.'
        : 'AI jobs are refused until an owner or admin replaces the key.',
    };
  }
  // ACC-05: members who cannot manage keys do not get the key's test status, so never claim it is ready.
  if (!state.providers) {
    return {
      tone: 'neutral',
      title: `New AI jobs use: ${activeLabel(state)}`,
      body: 'An owner or admin added and manages this key.',
    };
  }
  if (key?.status === 'unchecked') {
    return {
      tone: 'info',
      title: `Your ${label} API key is saved${last4}`,
      body: 'It has not been tested yet. AI features will use it; choose Test connection to confirm it works.',
    };
  }
  return {
    tone: 'ready',
    title: `Your ${label} API key is configured${last4}`,
    body: `You are ready to use the AI features: drafts, the Advisor, reviews, reports and the Architect now run on this key. ${state.efforts.length} of 4 AI levels available.`,
  };
}

function Banner({ state, children }: { state: AiProviderState; children?: React.ReactNode }) {
  const { tone, title, body } = bannerOf(state);
  const Icon = tone === 'ready' ? CircleCheck : tone === 'problem' ? CircleAlert : Info;
  return (
    <div
      role="status"
      data-tone={tone}
      className={cn('flex flex-wrap items-start gap-3 rounded-xl border p-3', BANNER[tone])}
    >
      <Icon
        aria-hidden
        className={cn(
          'mt-0.5 size-4 shrink-0',
          tone === 'ready'
            ? 'text-healthy'
            : tone === 'problem'
              ? 'text-critical'
              : tone === 'info'
                ? 'text-info'
                : 'text-muted',
        )}
      />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{title}</div>
        <p className="text-xs text-muted">{body}</p>
      </div>
      {children}
    </div>
  );
}

function KeyStatus({ summary }: { summary: ProviderKeySummary }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <KeyRound className="size-4 text-muted" aria-hidden />
      <span className="font-mono text-xs" aria-label={`Key ending in ${summary.last4}`}>
        ••••{summary.last4}
      </span>
      <Badge
        tone={
          summary.status === 'valid'
            ? 'healthy'
            : summary.status === 'invalid'
              ? 'critical'
              : 'info'
        }
      >
        {summary.status === 'valid'
          ? 'Valid'
          : summary.status === 'invalid'
            ? 'Rejected'
            : 'Not tested'}
      </Badge>
      <span className="text-xs text-muted">
        {summary.status === 'unchecked'
          ? `saved ${relativeTime(summary.updatedAt)}`
          : `checked ${relativeTime(summary.checkedAt)}`}
      </span>
      {summary.status === 'valid' && summary.efforts.length < 4 && (
        <span className="text-xs text-warning">
          {summary.efforts.length} of 4 AI levels available
        </span>
      )}
    </div>
  );
}

function KeyForm({ workspaceId, state }: { workspaceId: string; state: AiProviderState }) {
  const providers = state.providers ?? [];
  const firstOffered =
    state.active !== 'platform'
      ? state.active
      : (providers.find((p) => p.offered)?.provider ?? 'openai');
  const [provider, setProvider] = useState<AiProviderId>(firstOffered);
  const [apiKey, setApiKey] = useState('');
  const [lastCheck, setLastCheck] = useState<AiCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fieldId = useId();
  const save = useSaveProviderKey();
  const check = useCheckProviderKey();
  const remove = useRemoveProviderKey();
  const use = useSetAiProvider();
  const busy = save.isPending || check.isPending || remove.isPending || use.isPending;

  const entry = providers.find((p) => p.provider === provider);
  const offered = entry?.offered ?? false;
  const summary = entry?.key ?? null;
  const info = PROVIDER[provider];
  const active = state.active === provider;

  const options: SelectOption<AiProviderId>[] = providers.map((p) => ({
    value: p.provider,
    label: PROVIDER[p.provider].label,
    description: p.offered
      ? p.key
        ? `Key ••••${p.key.last4} saved`
        : 'No key yet'
      : 'Not available on this deployment: the server has no Crest gateway address (CREST_GATEWAY_URL).',
    disabled: !p.offered,
  }));

  const choose = (next: AiProviderId) => {
    setProvider(next);
    setApiKey('');
    setLastCheck(null);
    setError(null);
  };

  const submit = (test: boolean) => {
    const key = apiKey.trim();
    setError(null);
    setLastCheck(null);
    if (!key) return;
    // ACC-06: a key the server would refuse is never sent; it stays in the field to be corrected.
    const checked = saveProviderKeyRequestSchema.shape.apiKey.safeParse(key);
    if (!checked.success) {
      setError(checked.error.issues[0]?.message ?? 'This is not a valid API key.');
      return;
    }
    // The key leaves the field at once: it is sent once and never kept in the page.
    setApiKey('');
    save.mutate(
      { workspaceId, provider, apiKey: key, test },
      {
        onSuccess: (result) => {
          setLastCheck(result.check);
          toast.success(
            test
              ? `Your ${info.label} API key is configured`
              : `Your ${info.label} API key is saved`,
            {
              description: test
                ? 'You are ready to use the AI features.'
                : 'It has not been tested yet; choose Test connection to confirm it.',
            },
          );
        },
        onError: (failure) => setError(failure.message),
      },
    );
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    submit(true);
  };

  const onCheck = () => {
    setError(null);
    check.mutate(
      { workspaceId, provider },
      {
        onSuccess: (result) => setLastCheck(result.check),
        onError: (failure) => setError(failure.message),
      },
    );
  };

  const onRemove = () => {
    setError(null);
    setLastCheck(null);
    remove.mutate(
      { workspaceId, provider },
      {
        onSuccess: () => toast.success(`${info.label} key removed`),
        onError: (failure) => setError(failure.message),
      },
    );
  };

  const onUse = () =>
    use.mutate(
      { workspaceId, active: provider },
      {
        onSuccess: () => toast.success(`New AI jobs now use the ${info.label} key`),
        onError: (failure) => setError(failure.message),
      },
    );

  return (
    <form
      onSubmit={onSubmit}
      className="flex flex-col gap-3 rounded-xl border border-line p-4"
      data-provider={provider}
      aria-label="AI provider key"
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-[260px] max-w-full">
          <label htmlFor={`${fieldId}-provider`} className="text-xs font-medium text-muted">
            Provider
          </label>
          <Select<AiProviderId>
            id={`${fieldId}-provider`}
            aria-label="Provider"
            value={provider}
            onValueChange={choose}
            options={options}
            disabled={busy}
            className="mt-1 w-full"
          />
        </div>
        {active && <Badge tone="accent">In use</Badge>}
      </div>
      <p className="text-xs text-muted">
        {offered
          ? info.description
          : 'Not available on this deployment: the server has no Crest gateway address (CREST_GATEWAY_URL).'}
      </p>

      {summary && <KeyStatus summary={summary} />}

      {offered && (
        <>
          <div>
            <label htmlFor={fieldId} className="text-xs font-medium text-muted">
              {summary ? 'Replace the API key' : 'API key'}
            </label>
            <Input
              id={fieldId}
              type="password"
              name={`ai-key-${provider}`}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              data-1p-ignore
              data-lpignore="true"
              placeholder={info.placeholder}
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              disabled={busy}
              className="mt-1"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={busy || apiKey.trim() === ''}
              onClick={() => submit(false)}
            >
              {save.isPending && save.variables?.test === false ? (
                <Spinner />
              ) : (
                <Save className="size-4" aria-hidden />
              )}
              Save
            </Button>
            <Button type="submit" variant="primary" disabled={busy || apiKey.trim() === ''}>
              {save.isPending && save.variables?.test !== false ? (
                <Spinner />
              ) : (
                <PlugZap className="size-4" aria-hidden />
              )}
              {save.isPending && save.variables?.test !== false ? 'Testing…' : 'Save & test'}
            </Button>
            {summary && (
              <>
                <Button type="button" variant="outline" onClick={onCheck} disabled={busy}>
                  {check.isPending ? <Spinner /> : <PlugZap className="size-4" aria-hidden />}
                  Test connection
                </Button>
                {!active && summary.status !== 'invalid' && (
                  <Button type="button" variant="outline" onClick={onUse} disabled={busy}>
                    Use this provider
                  </Button>
                )}
                <Button type="button" variant="danger" onClick={onRemove} disabled={busy}>
                  <Trash2 className="size-4" aria-hidden />
                  Remove key
                </Button>
              </>
            )}
          </div>
        </>
      )}

      {lastCheck && (
        <p
          role="status"
          className={
            lastCheck.ok
              ? 'flex items-start gap-2 text-sm text-muted'
              : 'flex items-start gap-2 text-sm text-critical'
          }
        >
          {lastCheck.ok ? (
            <CircleCheck className="mt-0.5 size-4 shrink-0 text-healthy" aria-hidden />
          ) : (
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          )}
          <span>
            {lastCheck.message}
            {lastCheck.latencyMs != null && (
              <span className="text-subtle"> Answered in {lastCheck.latencyMs} ms.</span>
            )}
          </span>
        </p>
      )}
      {error && (
        <p role="alert" className="flex items-start gap-2 text-sm text-critical">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}
    </form>
  );
}

export function AiProviderSection({ workspaceId }: { workspaceId: string }) {
  const state = useAiProvider(workspaceId);
  const use = useSetAiProvider();
  const ref = useRef<HTMLElement>(null);
  const location = useLocation();

  // The home page links here with #ai-provider: bring the section into view once it has loaded.
  useEffect(() => {
    if (location.hash === `#${AI_PROVIDER_ANCHOR}` && state.data) {
      ref.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  }, [location.hash, state.data]);

  return (
    <section
      ref={ref}
      id={AI_PROVIDER_ANCHOR}
      aria-labelledby="ai-provider-title"
      className="scroll-mt-20"
    >
      <h2 id="ai-provider-title" className="text-base font-semibold">
        AI provider
      </h2>
      <p className="mt-1 text-sm text-muted">
        Run this workspace’s AI on your own Crest or OpenAI key. The key is stored encrypted and
        never shown again: only its last four characters are.
      </p>
      <div className="mt-4 flex flex-col gap-3">
        {state.isPending ? (
          <Skeleton className="h-24" />
        ) : state.isError ? (
          <p className="text-sm text-danger">Could not load the AI provider.</p>
        ) : (
          <>
            <Banner state={state.data}>
              {state.data.canManage && state.data.active !== 'platform' && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={use.isPending}
                  onClick={() =>
                    use.mutate(
                      { workspaceId, active: 'platform' },
                      {
                        onSuccess: () => toast.success('New AI jobs now use the platform’s AI'),
                        onError: (failure) =>
                          toast.error('Could not switch', { description: failure.message }),
                      },
                    )
                  }
                >
                  Use the platform’s AI instead
                </Button>
              )}
            </Banner>
            {state.data.canManage ? (
              <KeyForm workspaceId={workspaceId} state={state.data} />
            ) : (
              <p className="text-sm text-muted">
                Only a workspace owner or admin can add or change the AI key.
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
