import type {
  ConfirmedRequirement,
  CoverageReport,
  KnowledgeSubset,
  ProjectDetail,
  RequirementSpec,
} from '@systemcraft/domain';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, CircleDashed, X } from 'lucide-react';
import { useState } from 'react';
import { usePreview } from '@/features/results';
import { isApiError } from '@/shared/api/client';
import { keys } from '@/shared/api/queries';
import { Badge, Button, Select, Spinner, Tooltip } from '@/shared/ui';
import { putRequirement } from './api';
import { openAssistant } from './store';

// AIA-FR-20: the requirement as a checklist. Every change saves a revision, and the preview worker checks the design
// against it at once: the editor hands each new revision to the worker as the policy.

type Level = 'must' | 'should';
interface Edit {
  spec: RequirementSpec;
  traits: string[];
  confirmed: boolean;
}

const EMPTY: Edit = {
  spec: {
    domain: 'generic',
    summary: '',
    capabilities: [],
    stated: [],
    unmapped: [],
    assumptions: [],
  },
  traits: [],
  confirmed: true,
};

const words = (id: string) => {
  const text = id.replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

function CapabilityState({ id, coverage }: { id: string; coverage: CoverageReport | null }) {
  const found = coverage?.capabilities.find((c) => c.id === id);
  if (!found) return null;
  return found.status === 'covered' ? (
    <span className="flex items-center gap-1 text-xs text-healthy">
      <CircleCheck className="size-3.5" aria-hidden /> Covered by the design
    </span>
  ) : (
    <span className="flex items-start gap-1 text-xs text-warning">
      <CircleDashed className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span className="min-w-0 break-words">Gap{found.reason ? `: ${found.reason}` : ''}</span>
    </span>
  );
}

export function RequirementsChecklist({
  projectId,
  requirement,
  knowledge,
  canEdit,
}: {
  projectId: string;
  requirement: ConfirmedRequirement | null;
  knowledge: KnowledgeSubset;
  canEdit: boolean;
}) {
  const client = useQueryClient();
  const coverage = usePreview((s) => s.coverage);
  const [problem, setProblem] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (edit: Edit) =>
      putRequirement(projectId, { expectedRev: requirement?.rev ?? null, ...edit }),
    onMutate: () => setProblem(null),
    onSuccess: (saved) => {
      // The editor watches the project's requirement and rechecks the design in the worker.
      client.setQueryData<ProjectDetail>(keys.project(projectId), (old) =>
        old ? { ...old, requirement: saved.requirement, coverage: saved.coverage } : old,
      );
      void client.invalidateQueries({ queryKey: keys.project(projectId) });
    },
    onError: (error) => {
      const stale = isApiError(error, 'E_STALE_REQUIREMENT');
      setProblem(
        stale
          ? 'Someone else changed the requirements. The current ones are shown now; make your change again.'
          : error.message,
      );
      if (stale) void client.invalidateQueries({ queryKey: keys.project(projectId) });
    },
  });
  const { spec, traits } = requirement ?? EMPTY;
  // A person's own change is a confirmed statement; a draft's requirement stays a draft until they confirm it.
  const change = (patch: { spec?: Partial<RequirementSpec>; traits?: string[] }) =>
    save.mutate({
      spec: { ...spec, ...patch.spec },
      traits: patch.traits ?? traits,
      confirmed: requirement?.confirmed ?? true,
    });
  const setLevel = (id: string, level: Level | 'none') =>
    change({
      spec: {
        capabilities: [
          ...spec.capabilities.filter((c) => c.id !== id),
          ...(level === 'none' ? [] : [{ id, level }]),
        ].sort((a, b) => (a.id < b.id ? -1 : 1)),
      },
    });
  const listed = new Set(spec.capabilities.map((c) => c.id));
  const labelOf = (id: string) => knowledge.capabilities.find((c) => c.id === id)?.label ?? id;
  const locked = !canEdit || save.isPending;

  return (
    <div className="space-y-5 p-4">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-text">What the design must do</h3>
          {requirement &&
            (requirement.confirmed ? (
              <Badge tone="healthy">Confirmed</Badge>
            ) : (
              <Badge tone="warning">Not confirmed yet</Badge>
            ))}
          {save.isPending && (
            <span role="status" className="flex items-center gap-1 text-xs text-muted">
              <Spinner className="size-3" /> Saving…
            </span>
          )}
        </div>
        {requirement ? (
          spec.summary && <p className="text-[13px] text-muted">{spec.summary}</p>
        ) : (
          <p className="text-[13px] text-muted">
            This project has no requirements yet, so the design is only checked against its targets.
            Add what it must do, or{' '}
            <button
              type="button"
              className="text-accent hover:underline"
              onClick={() => openAssistant('draft')}
            >
              describe the system
            </button>
            .
          </p>
        )}
        {requirement && !requirement.confirmed && canEdit && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warning/40 bg-warning/8 p-2.5 text-xs text-text">
            <span className="min-w-0 flex-1">
              The AI read these from your description. Correct them, then confirm.
            </span>
            <Button
              variant="primary"
              size="sm"
              disabled={save.isPending}
              onClick={() => save.mutate({ spec, traits, confirmed: true })}
            >
              Confirm
            </Button>
          </div>
        )}
        {problem && (
          <p role="alert" className="text-xs text-critical">
            {problem}
          </p>
        )}
      </div>

      <ul aria-label="Capabilities" className="space-y-2">
        {spec.capabilities.map(({ id, level }) => (
          <li key={id} className="rounded-lg border border-line p-2.5">
            <div className="flex items-center gap-2">
              <Tooltip content={knowledge.capabilities.find((c) => c.id === id)?.description}>
                <span tabIndex={0} className="min-w-0 flex-1 text-[13px] font-medium text-text">
                  {labelOf(id)}
                </span>
              </Tooltip>
              <Select<Level>
                size="sm"
                className="w-28"
                aria-label={`Importance of ${labelOf(id)}`}
                value={level}
                disabled={locked}
                options={[
                  { value: 'must', label: 'Must' },
                  { value: 'should', label: 'Should' },
                ]}
                onValueChange={(next) => setLevel(id, next)}
              />
              {canEdit && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${labelOf(id)}`}
                  disabled={locked}
                  onClick={() => setLevel(id, 'none')}
                >
                  <X className="size-3.5" />
                </Button>
              )}
            </div>
            <div className="mt-1">
              <CapabilityState id={id} coverage={coverage} />
            </div>
          </li>
        ))}
      </ul>
      {canEdit && (
        <Select
          aria-label="Add a capability"
          placeholder="Add a capability…"
          value={undefined}
          disabled={locked}
          options={knowledge.capabilities
            .filter((c) => !listed.has(c.id))
            .map((c) => ({ value: c.id, label: c.label }))}
          onValueChange={(id) => setLevel(id, 'must')}
        />
      )}

      <section aria-labelledby="traits" className="space-y-2">
        <h3 id="traits" className="text-sm font-semibold text-text">
          Characteristics
        </h3>
        <p className="text-xs text-muted">They decide which rules the design is checked against.</p>
        <ul className="flex flex-wrap gap-1.5">
          {traits.map((id) => (
            <li key={id}>
              <Badge
                tone="info"
                title={knowledge.traits.find((t) => t.id === id)?.definition}
                className="pr-1"
              >
                {words(id)}
                {canEdit ? (
                  <button
                    type="button"
                    aria-label={`Remove ${words(id)}`}
                    disabled={locked}
                    className="rounded-full p-0.5 hover:bg-info/20 focus-visible:ring-2 focus-visible:ring-accent"
                    onClick={() => change({ traits: traits.filter((t) => t !== id) })}
                  >
                    <X className="size-3" aria-hidden />
                  </button>
                ) : (
                  <span className="w-0.5" />
                )}
              </Badge>
            </li>
          ))}
        </ul>
        {canEdit && (
          <Select
            aria-label="Add a characteristic"
            placeholder="Add a characteristic…"
            value={undefined}
            disabled={locked}
            options={knowledge.traits
              .filter((t) => !traits.includes(t.id))
              .map((t) => ({ value: t.id, label: words(t.id), description: t.definition }))}
            onValueChange={(id) => change({ traits: [...traits, id].sort() })}
          />
        )}
      </section>

      {spec.unmapped.length > 0 && (
        <section aria-labelledby="unmapped" className="space-y-1.5">
          <h3 id="unmapped" className="text-sm font-semibold text-text">
            Not checked
          </h3>
          <p className="text-xs text-muted">
            No check covers these phrases yet. Review them yourself.
          </p>
          <ul className="list-disc space-y-0.5 pl-5 text-[13px] text-text">
            {spec.unmapped.map((phrase, i) => (
              <li key={i} className="break-words">
                {phrase}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
