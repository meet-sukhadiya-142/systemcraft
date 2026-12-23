import {
  type ArchitectureExport,
  architectureExportSchema,
  EXPORT_MEDIA_TYPE,
  type Meta,
  sanitiseLabel,
  type VersionDetail,
} from '@systemcraft/domain';

// EDT-10: the portable JSON export (CONTRACTS §3.1) is built in the browser from a saved version and the
// server's bundle versions; import goes through POST /api/import (§5.11).

export function buildExport(
  version: VersionDetail,
  meta: Meta,
  now = new Date(),
): ArchitectureExport {
  const { engine, catalog, pricingSnapshot, assumptions, knowledge } = meta.versions;
  return {
    mediaType: EXPORT_MEDIA_TYPE,
    formatVersion: '1.0',
    exportedAt: now.toISOString(),
    doc: version.doc,
    inputOrigins: version.inputOrigins,
    versions: { engine, catalog, pricingSnapshot, assumptions, knowledge },
    digests: meta.digests,
    requirement: null,
    verification:
      version.inputHash && version.resultHash
        ? { inputHash: version.inputHash, resultHash: version.resultHash }
        : null,
  };
}

/** A file name from the project name: letters, digits and dashes only. */
export const exportFileName = (name: string) =>
  `${
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'architecture'
  }.systemcraft.json`;

export function downloadJson(fileName: string, value: unknown) {
  const blob = new Blob([`${JSON.stringify(value, null, 2)}\n`], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export type ParsedImport = { ok: true; file: ArchitectureExport } | { ok: false; reason: string };

/** Checks the envelope in the browser so an obviously wrong file never reaches the server. */
export function parseImport(text: string): ParsedImport {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'The file is not valid JSON.' };
  }
  const parsed = architectureExportSchema.safeParse(raw);
  if (parsed.success) return { ok: true, file: parsed.data };
  const mediaType = (raw as { mediaType?: unknown } | null)?.mediaType;
  if (mediaType !== EXPORT_MEDIA_TYPE) {
    return { ok: false, reason: 'This is not a SystemCraft architecture export.' };
  }
  const first = parsed.error.issues[0];
  return {
    ok: false,
    reason: `The export is malformed at /${first?.path.join('/') ?? ''}: ${first?.message ?? 'invalid'}.`,
  };
}

/** The suggested project name for an import or a duplicate, within the 60-character limit. */
export const copyName = (name: string, suffix: string) => {
  const base = sanitiseLabel(name) || 'Architecture';
  const room = 60 - [...suffix].length - 1;
  return `${[...base].slice(0, room).join('').trimEnd()} ${suffix}`;
};
