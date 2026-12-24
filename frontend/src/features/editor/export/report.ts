import type { InputOrigins, StoredRun, ValidResult, VersionDetail } from '@systemcraft/domain';
import type { ReferenceResponse } from '@/shared/api/queries';
import { formatMoney } from '@/shared/ui';

// EDT-10 PDF content, built from the saved head's stored canonical run only: the engine computed every
// number here, and each one links to the run inspector at its JSON Pointer; every price links to its
// official source. This module is pure, so the content is tested without drawing a PDF.

export interface Cell {
  text: string;
  /** A clickable link: the run inspector for a metric, the official page for a price or a source. */
  url?: string;
}

export interface Section {
  title: string;
  note?: string;
  head: string[];
  rows: Cell[][];
}

export interface ReportInput {
  projectId: string;
  projectName: string;
  /** `window.location.origin`, for absolute run-inspector links. */
  origin: string;
  version: VersionDetail;
  run: StoredRun;
  reference: ReferenceResponse | null;
  now: Date;
}

export interface Report {
  title: string;
  subtitle: string[];
  sections: Section[];
}

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** Characters outside what jsPDF's standard fonts draw (printable Latin-1 and common punctuation). */
const PDF_UNSUPPORTED = new RegExp(
  '[^\\u0020-\\u007e\\u00a0-\\u00ff\\u2013\\u2014\\u2018\\u2019\\u201c\\u201d\\u2022\\u2026]',
  'g',
);

/** Plain text a standard PDF font can draw: arrows and other symbols become ASCII. */
export const pdfText = (text: string) =>
  text
    .replace(/→/g, '->')
    .replace(/←/g, '<-')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/×/g, 'x')
    .replace(PDF_UNSUPPORTED, '?');

const show = (value: unknown): string =>
  typeof value === 'number'
    ? number.format(value)
    : typeof value === 'string' || typeof value === 'boolean'
      ? String(value)
      : JSON.stringify(value);

export function inspectorLink(input: ReportInput, pointer: string): string {
  const params = new URLSearchParams({ run: input.run.runId, pointer });
  return `${input.origin}/p/${encodeURIComponent(input.projectId)}?${params.toString()}`;
}

const originOf = (origins: InputOrigins, pointer: string) => origins[pointer] ?? 'user';

function inputsSection(input: ReportInput): Section {
  const { doc } = input.version;
  const rows: Cell[][] = [];
  const add = (group: string, values: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) continue;
      const pointer = `/${group}/${key}`;
      rows.push([
        { text: `${group}.${key}` },
        { text: show(value) },
        { text: originOf(input.version.inputOrigins, pointer) },
      ]);
    }
  };
  add('workload', doc.workload);
  add('constraints', doc.constraints);
  return {
    title: 'Workload, constraints and peaks',
    note: 'Origin: user (entered), assumed (a default the engine used) or sample.',
    head: ['Input', 'Value', 'Origin'],
    rows,
  };
}

function verdictSection(input: ReportInput, result: ValidResult): Section {
  const rows = result.verdict.checks.map((check): Cell[] => {
    const actual =
      'actual' in check
        ? typeof check.actual === 'number'
          ? `${number.format(check.actual)} ${check.unit}`
          : check.actual
        : 'unavailable';
    const pointer = 'evidencePointer' in check ? check.evidencePointer : '/verdict';
    return [
      { text: check.check },
      { text: 'regime' in check && check.regime ? check.regime : 'all' },
      { text: check.status },
      { text: actual, url: inspectorLink(input, pointer) },
      { text: `${number.format(check.target)} ${check.unit}` },
    ];
  });
  return {
    title: `Verdict: ${result.verdict.overall}`,
    note: 'Each actual value opens the run inspector with the same number and its derivation.',
    head: ['Check', 'Regime', 'Status', 'Actual', 'Target'],
    rows,
  };
}

function nodesSection(input: ReportInput, result: ValidResult): Section {
  const labels = new Map(input.version.doc.nodes.map((n) => [n.id, n.label]));
  const rows: Cell[][] = [];
  for (const [regime, regimeResult] of Object.entries(result.regimes)) {
    for (const [nodeId, metrics] of Object.entries(regimeResult.nodes)) {
      const binding = metrics.binding;
      const utilisation = binding ? metrics.utilisation[binding] : undefined;
      const util =
        typeof utilisation === 'number' ? `${number.format(utilisation * 100)}% ${binding}` : '-';
      const pointer = binding
        ? `/regimes/${regime}/nodes/${nodeId}/utilisation/${binding}`
        : `/regimes/${regime}/nodes/${nodeId}/health`;
      rows.push([
        { text: labels.get(nodeId) ?? nodeId },
        { text: regime },
        { text: metrics.health },
        { text: util, url: inspectorLink(input, pointer) },
      ]);
    }
  }
  return {
    title: 'Node metrics',
    head: ['Component', 'Regime', 'Health', 'Utilisation'],
    rows,
  };
}

function costSection(input: ReportInput, result: ValidResult): Section {
  if (result.cost.status !== 'AVAILABLE') {
    return {
      title: 'Cost',
      note: `Cost unavailable: ${result.cost.reason.message} A missing price is never estimated.`,
      head: ['Item', 'Amount'],
      rows: [],
    };
  }
  const labels = new Map(input.version.doc.nodes.map((n) => [n.id, n.label]));
  const rows: Cell[][] = result.cost.lines.map((line, index) => {
    const price = line.priceRefs[0];
    return [
      { text: line.nodeId ? `${labels.get(line.nodeId) ?? line.nodeId}: ${line.item}` : line.item },
      { text: `${number.format(line.quantity)} ${line.unit}` },
      {
        text: formatMoney(line.microUsd),
        url: inspectorLink(input, `/cost/lines/${index}/microUsd`),
      },
      {
        text: price.origin === 'organiser_chart' ? 'Organiser chart' : 'AWS price',
        url: price.sourceUrl,
      },
    ];
  });
  rows.push([
    { text: 'Total per month' },
    { text: '' },
    {
      text: formatMoney(result.cost.totalMicroUsd),
      url: inspectorLink(input, '/cost/totalMicroUsd'),
    },
    { text: '' },
  ]);
  return {
    title: 'Cost',
    note: `Pricing snapshot ${result.cost.snapshot.id}, retrieved ${result.cost.snapshot.retrievedAt}. Each source opens the official price page.`,
    head: ['Line', 'Quantity', 'Per month', 'Source'],
    rows,
  };
}

function assumptionsSection(result: ValidResult): Section {
  return {
    title: 'Assumptions applied',
    note: 'Values the design leaves open, filled from the reviewed assumptions register.',
    head: ['Value', 'Used', 'From'],
    rows: result.assumptionsApplied.map((a): Cell[] => [
      { text: a.key },
      { text: show(a.value) },
      { text: a.source },
    ]),
  };
}

function capacitySection(input: ReportInput): Section {
  const variants = new Set(input.version.doc.nodes.map((n) => n.variant));
  const rows = (input.reference?.capacity ?? [])
    .filter((entry) => variants.has(entry.variant))
    .map((entry): Cell[] => [
      { text: entry.variant },
      { text: entry.dimension },
      {
        text:
          entry.value === undefined
            ? 'not modelled'
            : `${number.format(entry.value)} ${entry.unit}`,
      },
      { text: entry.sourceType, url: entry.sourceUrl },
    ]);
  return {
    title: 'Capacity sources',
    head: ['Component', 'Dimension', 'Capacity', 'Source'],
    rows,
  };
}

export function reportContent(input: ReportInput): Report {
  const { result } = input.run;
  return {
    title: pdfText(input.projectName),
    subtitle: [
      `Exported ${input.now.toISOString().slice(0, 16).replace('T', ' ')} UTC from SystemCraft`,
      `Version ${input.version.versionId} · run ${input.run.runId} · engine ${result.versions.engine} · catalog ${result.versions.catalog}`,
      `Verified: the server engine computed every number (result ${result.resultHash.slice(0, 16)}…).`,
      'No decision report is included for this version.',
    ],
    sections: [
      inputsSection(input),
      verdictSection(input, result),
      nodesSection(input, result),
      costSection(input, result),
      assumptionsSection(result),
      capacitySection(input),
    ],
  };
}
