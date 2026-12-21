import type { EdgeSpec } from '@systemcraft/domain';
import { ArrowLeftRight, Trash } from 'lucide-react';
import { useMemo } from 'react';
import { edgeIssues, type CatalogIndex } from '../canvas/connect';
import { deleteElements } from '../canvas/operations';
import type { DocMaps } from '../store/toDoc';
import { Button } from '../ui/button';
import { NumberField, SelectField } from './fields';
import { nodeLabel, reverseEdge, updateEdge } from './operations';
import { edgeFieldIssues } from './validation';

const MODES = [
  { value: 'sync', label: 'sync (caller waits)' },
  { value: 'async', label: 'async (fire and forget)' },
];
const CARRIES = [
  { value: 'auto', label: 'auto' },
  { value: 'reads', label: 'reads only' },
  { value: 'writes', label: 'writes only' },
  { value: 'both', label: 'reads and writes' },
];
const ROUTING = [
  { value: 'split', label: 'split (weighted)' },
  { value: 'fanout', label: 'fan-out (share)' },
];

/** A§6.5 edge mode: mode, carries, routing, calls per request, retry (advanced), hop latency, payload, Reverse, Delete. */
export function EdgePanel({
  edge,
  doc,
  catalog,
  disabled,
}: {
  edge: EdgeSpec;
  doc: DocMaps;
  catalog: CatalogIndex;
  disabled: boolean;
}) {
  const pairIssues = useMemo(() => edgeIssues(edge, doc, catalog), [edge, doc, catalog]);
  const issues = useMemo(() => edgeFieldIssues(edge), [edge]);
  const set = (change: (draft: EdgeSpec) => void) => updateEdge(edge.id, change);
  const setRetry = (field: 'maxRetries' | 'failureRate', value: number | undefined) =>
    set((draft) => {
      const next = {
        maxRetries: draft.retry?.maxRetries,
        failureRate: draft.retry?.failureRate,
        [field]: value,
      };
      const unset = (number: number | undefined) => number === undefined || number === 0;
      if (value === undefined && unset(next.maxRetries) && unset(next.failureRate)) {
        delete draft.retry;
      } else {
        draft.retry = { maxRetries: next.maxRetries ?? 0, failureRate: next.failureRate ?? 0 };
      }
    });
  const optional =
    <K extends 'weight' | 'callsPerRequest' | 'hopLatencyMs' | 'payloadKB'>(key: K) =>
    (value: number | undefined) =>
      set((draft) => {
        if (value === undefined) delete draft[key];
        else draft[key] = value;
      });
  const setShare = (side: 'read' | 'write', value: number | undefined) =>
    set((draft) => {
      const share = { ...draft.share };
      if (value === undefined) delete share[side];
      else share[side] = value;
      if (share.read === undefined && share.write === undefined) delete draft.share;
      else draft.share = share;
    });
  const setRouting = (side: 'read' | 'write', value: string | undefined) =>
    set((draft) => {
      const routing = { ...draft.routing };
      if (value === 'split' || value === 'fanout') routing[side] = value;
      else delete routing[side];
      if (routing.read === undefined && routing.write === undefined) delete draft.routing;
      else draft.routing = routing;
    });

  return (
    <div className="flex flex-col gap-4" aria-label={`Connection ${edge.id}`}>
      <div className="flex flex-col">
        <span className="text-sm font-semibold">
          {nodeLabel(doc.nodesById, edge.source)} → {nodeLabel(doc.nodesById, edge.target)}
        </span>
        <span className="font-mono text-xs text-muted-foreground">{edge.id}</span>
      </div>
      <SelectField
        label="Mode"
        value={edge.mode}
        options={MODES}
        error={
          pairIssues[0] === undefined
            ? undefined
            : `${pairIssues[0].code} · ${pairIssues[0].message}`
        }
        disabled={disabled}
        onCommit={(mode) => {
          if (mode === 'sync' || mode === 'async') {
            set((draft) => {
              draft.mode = mode;
            });
          }
        }}
      />
      <SelectField
        label="Carries"
        value={edge.carries}
        options={CARRIES}
        disabled={disabled}
        onCommit={(carries) => {
          if (
            carries === 'auto' ||
            carries === 'reads' ||
            carries === 'writes' ||
            carries === 'both'
          ) {
            set((draft) => {
              draft.carries = carries;
            });
          }
        }}
      />
      <fieldset className="flex flex-col gap-3 rounded-md border p-3">
        <legend className="px-1 text-xs font-semibold">Routing</legend>
        <SelectField
          label="Reads"
          value={edge.routing?.read}
          options={ROUTING}
          emptyLabel="Not set"
          disabled={disabled}
          onCommit={(value) => setRouting('read', value)}
        />
        <SelectField
          label="Writes"
          value={edge.routing?.write}
          options={ROUTING}
          emptyLabel="Not set"
          disabled={disabled}
          onCommit={(value) => setRouting('write', value)}
        />
        <NumberField
          label="Split weight"
          value={edge.weight}
          min={0}
          hint="≥ 0"
          error={issues.get('weight')}
          disabled={disabled}
          onCommit={optional('weight')}
        />
        <NumberField
          label="Fan-out share, reads"
          value={edge.share?.read}
          min={0}
          max={1}
          hint="0–1"
          error={issues.get('share/read')}
          disabled={disabled}
          onCommit={(value) => setShare('read', value)}
        />
        <NumberField
          label="Fan-out share, writes"
          value={edge.share?.write}
          min={0}
          max={1}
          hint="0–1"
          error={issues.get('share/write')}
          disabled={disabled}
          onCommit={(value) => setShare('write', value)}
        />
      </fieldset>
      <NumberField
        label="Calls per request"
        value={edge.callsPerRequest}
        min={0}
        max={100}
        hint="> 0, ≤ 100"
        error={issues.get('callsPerRequest')}
        disabled={disabled}
        onCommit={optional('callsPerRequest')}
      />
      <details className="rounded-md border p-3">
        <summary className="cursor-pointer text-xs font-semibold">Retry policy (advanced)</summary>
        <div className="mt-3 flex flex-col gap-3">
          <NumberField
            label="Max retries"
            value={edge.retry?.maxRetries}
            min={0}
            max={10}
            step={1}
            hint="0–10"
            error={issues.get('retry/maxRetries')}
            disabled={disabled}
            onCommit={(value) => setRetry('maxRetries', value)}
          />
          <NumberField
            label="Failure rate"
            value={edge.retry?.failureRate}
            min={0}
            max={1}
            hint="0–1"
            error={issues.get('retry/failureRate')}
            disabled={disabled}
            onCommit={(value) => setRetry('failureRate', value)}
          />
        </div>
      </details>
      <NumberField
        label="Hop latency"
        unit="ms"
        value={edge.hopLatencyMs}
        min={0}
        disabled={disabled}
        onCommit={optional('hopLatencyMs')}
      />
      <NumberField
        label="Payload override"
        unit="KB"
        value={edge.payloadKB}
        min={0}
        disabled={disabled}
        onCommit={optional('payloadKB')}
      />
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => reverseEdge(edge.id)}
        >
          <ArrowLeftRight aria-hidden />
          Reverse
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => deleteElements([], [edge.id])}
        >
          <Trash aria-hidden />
          Delete connection
        </Button>
      </div>
    </div>
  );
}
