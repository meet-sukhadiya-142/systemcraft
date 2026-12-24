import type { ArchitectureExport, Meta } from '@systemcraft/domain';
import { CircleAlert, CircleCheck, TriangleAlert } from 'lucide-react';
import { isApiError } from '@/shared/api/client';
import { relativeTime } from '@/shared/format';

// EDT-10 import screen: what the file holds, checked against this server before it is sent, and the
// server's reasons when it refuses one. Incompatible inputs are reported, never redrawn or substituted.

const VERSION_LABELS = {
  engine: 'Engine',
  catalog: 'Catalog',
  pricingSnapshot: 'Pricing snapshot',
  assumptions: 'Assumptions',
  knowledge: 'Knowledge',
} as const;

/** The bundle versions in the file that this server does not carry (import would be refused). */
export function bundleMismatches(file: ArchitectureExport, meta: Meta | undefined) {
  if (!meta) return [];
  return (Object.keys(VERSION_LABELS) as (keyof typeof VERSION_LABELS)[])
    .filter((key) => file.versions[key] !== meta.versions[key])
    .map((key) => ({
      key,
      label: VERSION_LABELS[key],
      file: file.versions[key],
      server: meta.versions[key],
    }));
}

export function ImportSummary({
  file,
  meta,
}: {
  file: ArchitectureExport;
  meta: Meta | undefined;
}) {
  const assumed = Object.values(file.inputOrigins).filter((o) => o === 'assumed').length;
  const mismatches = bundleMismatches(file, meta);
  return (
    <section
      aria-label="What the file contains"
      className="mb-4 rounded-md border border-line p-3 text-xs"
    >
      <div className="mb-2 truncate text-sm font-medium text-text">{file.doc.name}</div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-muted">
        <dt>Components</dt>
        <dd className="text-text tabular-nums">{file.doc.nodes.length}</dd>
        <dt>Connections</dt>
        <dd className="text-text tabular-nums">{file.doc.edges.length}</dd>
        <dt>Assumed values</dt>
        <dd className="text-text tabular-nums">{assumed}</dd>
        <dt>Exported</dt>
        <dd className="text-text">{relativeTime(file.exportedAt)}</dd>
      </dl>
      <p className="mt-2 flex items-center gap-1.5 text-muted">
        {file.verification ? (
          <>
            <CircleCheck className="size-3.5 text-healthy" aria-hidden />
            Verified when exported; the import is checked against the same hashes.
          </>
        ) : (
          <>
            <TriangleAlert className="size-3.5 text-warning" aria-hidden />
            Not verified when exported; the server evaluates it on import.
          </>
        )}
      </p>
      {mismatches.length > 0 && (
        <div
          role="alert"
          className="mt-2 rounded-md border border-critical/40 bg-critical/10 p-2 text-critical"
        >
          <p className="font-medium">This server cannot import the file as it is:</p>
          <ul className="mt-1 flex flex-col gap-0.5">
            {mismatches.map((m) => (
              <li key={m.key}>
                {m.label} <span className="font-mono">{m.file}</span> is not available here (this
                server carries <span className="font-mono">{m.server}</span>).
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** The server's reasons for refusing an import (CONTRACTS §5.11), listed in the dialog. */
export function ImportError({ error }: { error: unknown }) {
  const lines: string[] = [];
  let title = 'The file could not be imported.';
  if (isApiError(error)) {
    if (error.code === 'E_GRAPH_INVALID') {
      title = 'The design in the file has validation errors:';
      for (const issue of error.details) {
        if (typeof issue.message === 'string') lines.push(issue.message);
      }
    } else if (error.code === 'E_UNKNOWN_VARIANT') {
      title = 'The file uses a component this server does not know.';
      lines.push(error.message);
      const suggestion = error.details.find((d) => typeof d.suggestion === 'string')?.suggestion;
      if (typeof suggestion === 'string') lines.push(`Closest known component: ${suggestion}.`);
    } else if (error.code === 'E_BUNDLE_MISSING') {
      title = 'The file needs data this server does not carry.';
      lines.push(error.message);
    } else if (error.code === 'E_ENGINE_TIMEOUT' || error.code === 'E_UNAVAILABLE') {
      title = 'The engine could not evaluate the file in time. Nothing was created; try again.';
    } else {
      lines.push(error.message);
    }
  } else if (error instanceof Error) {
    lines.push(error.message);
  }
  return (
    <div
      role="alert"
      className="mb-3 rounded-md border border-critical/40 bg-critical/10 p-2 text-xs text-critical"
    >
      <p className="flex items-center gap-1.5 font-medium">
        <CircleAlert className="size-3.5" aria-hidden /> {title}
      </p>
      {lines.length > 0 && (
        <ul className="mt-1 flex max-h-40 list-disc flex-col gap-0.5 overflow-auto pl-5">
          {lines.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
