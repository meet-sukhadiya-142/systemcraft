import { ExternalLink } from 'lucide-react';
import type { ReferenceResponse } from '@/shared/api/queries';
import { Badge, Input } from '@/shared/ui';
import { plain } from '../numbers';
import { SOURCE_TYPE } from '../sources';
import { type Column, SortableTable } from './SortableTable';

// RES-06: every formula, registry entry and assumption the engine uses, with its source.

type Formula = ReferenceResponse['formulas'][number];
type Capacity = ReferenceResponse['capacity'][number];
type Latency = ReferenceResponse['latency'][number];
type Assumption = ReferenceResponse['assumptions'][number];

const matches = (query: string) => {
  const q = query.trim().toLowerCase();
  return (row: unknown) => !q || JSON.stringify(row).toLowerCase().includes(q);
};

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

function Source({ url }: { url: string | undefined }) {
  if (!url) return <span className="text-subtle">—</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      className="inline-flex items-center gap-1 text-info hover:underline"
      title={url}
    >
      {hostOf(url)}
      <ExternalLink className="size-3" aria-hidden />
    </a>
  );
}

const mono = 'font-mono';

const FORMULAS: Column<Formula>[] = [
  {
    id: 'formulaId',
    header: 'Formula',
    value: (f) => f.formulaId,
    render: (f) => (
      <span id={`formula-${f.formulaId}`} className={mono}>
        {f.formulaId}
      </span>
    ),
  },
  { id: 'title', header: 'What it computes', value: (f) => f.title },
  {
    id: 'expression',
    header: 'Expression',
    value: (f) => f.expression,
    render: (f) => <span className={mono}>{f.expression}</span>,
  },
  { id: 'section', header: 'Section', value: (f) => f.section, className: 'whitespace-nowrap' },
];

const CAPACITY: Column<Capacity>[] = [
  { id: 'variant', header: 'Variant', value: (e) => e.variant, className: mono },
  { id: 'tier', header: 'Tier', value: (e) => e.tier, className: mono },
  { id: 'dimension', header: 'Dimension', value: (e) => e.dimension },
  {
    id: 'value',
    header: 'Capacity',
    value: (e) => e.value,
    render: (e) => (
      <span className="font-mono whitespace-nowrap">
        {e.value === undefined ? (e.formulaId ?? '—') : plain(e.value)} {e.unit}
      </span>
    ),
  },
  { id: 'scope', header: 'Per', value: (e) => e.scope },
  {
    id: 'sourceType',
    header: 'Source type',
    value: (e) => SOURCE_TYPE[e.sourceType],
    render: (e) => <Badge tone="neutral">{SOURCE_TYPE[e.sourceType]}</Badge>,
  },
  {
    id: 'sourceUrl',
    header: 'Source',
    value: (e) => e.sourceUrl,
    render: (e) => <Source url={e.sourceUrl} />,
  },
  { id: 'rationale', header: 'Rationale', value: (e) => e.rationale },
  { id: 'retrievedAt', header: 'Retrieved', value: (e) => e.retrievedAt, className: mono },
];

const LATENCY: Column<Latency>[] = [
  { id: 'variant', header: 'Variant', value: (e) => e.variant, className: mono },
  { id: 'tier', header: 'Tier', value: (e) => e.tier, className: mono },
  {
    id: 'lfMs',
    header: 'Fixed latency',
    value: (e) => e.lfMs,
    render: (e) => <span className={mono}>{plain(e.lfMs)} ms</span>,
  },
  {
    id: 'lfWriteExtraMs',
    header: 'Write extra',
    value: (e) => e.lfWriteExtraMs,
    render: (e) =>
      e.lfWriteExtraMs === undefined ? (
        '—'
      ) : (
        <span className={mono}>{plain(e.lfWriteExtraMs)} ms</span>
      ),
  },
  { id: 'model', header: 'Model', value: (e) => (e.model === 'mmc' ? 'M/M/c' : 'Delay') },
  {
    id: 'baseMs',
    header: 'Base',
    value: (e) => e.baseMs,
    render: (e) =>
      e.baseMs === undefined ? '—' : <span className={mono}>{plain(e.baseMs)} ms</span>,
  },
  {
    id: 'sourceType',
    header: 'Source type',
    value: (e) => SOURCE_TYPE[e.sourceType],
    render: (e) => <Badge tone="neutral">{SOURCE_TYPE[e.sourceType]}</Badge>,
  },
  {
    id: 'sourceUrl',
    header: 'Source',
    value: (e) => e.sourceUrl,
    render: (e) => <Source url={e.sourceUrl} />,
  },
  { id: 'rationale', header: 'Rationale', value: (e) => e.rationale },
  { id: 'retrievedAt', header: 'Retrieved', value: (e) => e.retrievedAt, className: mono },
];

const ASSUMPTIONS: Column<Assumption>[] = [
  { id: 'key', header: 'Key', value: (a) => a.key, className: mono },
  {
    id: 'value',
    header: 'Value',
    value: (a) => (typeof a.value === 'number' ? a.value : JSON.stringify(a.value)),
    render: (a) => (
      <span className={mono}>
        {typeof a.value === 'string' ? a.value : JSON.stringify(a.value)}
      </span>
    ),
  },
  { id: 'type', header: 'Type', value: (a) => a.type },
  { id: 'usedFor', header: 'Used for', value: (a) => a.usedFor },
  { id: 'rationale', header: 'Rationale', value: (a) => a.rationale },
];

function Section({
  id,
  title,
  count,
  children,
}: {
  id: string;
  title: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="flex items-baseline gap-2 text-base font-semibold text-text">
        {title}
        <span className="font-mono text-xs font-normal text-subtle">{count}</span>
      </h2>
      {children}
    </section>
  );
}

export function EngineReference({
  data,
  query,
  onQuery,
}: {
  data: ReferenceResponse;
  query: string;
  onQuery: (query: string) => void;
}) {
  const keep = matches(query);
  const formulas = data.formulas.filter(keep);
  const capacity = data.capacity.filter(keep);
  const latency = data.latency.filter(keep);
  const assumptions = data.assumptions.filter(keep);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Input
          type="search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder="Filter by formula, variant, tier or key"
          aria-label="Filter the reference"
          className="max-w-sm"
        />
        <p className="text-xs text-muted">
          Pricing snapshot <span className="font-mono text-text">{data.pricing.snapshotId}</span>,
          retrieved {data.pricing.retrievedAt}, {plain(data.pricing.entries)} price entries.
        </p>
      </div>
      <Section id="formulas" title="Formulas" count={formulas.length}>
        <SortableTable
          label="Formulas"
          rows={formulas}
          columns={FORMULAS}
          rowKey={(f) => f.formulaId}
          initialSort="formulaId"
        />
      </Section>
      <Section id="capacity" title="Capacity registry" count={capacity.length}>
        <SortableTable
          label="Capacity registry"
          rows={capacity}
          columns={CAPACITY}
          rowKey={(e, i) => `${e.variant}-${e.tier ?? ''}-${e.dimension}-${i}`}
          initialSort="variant"
        />
      </Section>
      <Section id="latency" title="Latency registry" count={latency.length}>
        <SortableTable
          label="Latency registry"
          rows={latency}
          columns={LATENCY}
          rowKey={(e, i) => `${e.variant}-${e.tier ?? ''}-${i}`}
          initialSort="variant"
        />
      </Section>
      <Section id="assumptions" title="Assumptions register" count={assumptions.length}>
        <SortableTable
          label="Assumptions register"
          rows={assumptions}
          columns={ASSUMPTIONS}
          rowKey={(a) => a.key}
          initialSort="key"
        />
      </Section>
    </div>
  );
}
