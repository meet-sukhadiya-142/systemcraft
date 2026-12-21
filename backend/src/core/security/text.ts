import { z } from 'zod';
import { Label, appErrorFromZod, sanitiseLabel } from '@systemcraft/domain';

// CONTRACTS §2 text limits at the server boundary: names are sanitised first, then held to the Label rules.

const NamedBody = z.object({ name: Label });

/** Trims, strips control characters and collapses whitespace; empty → 422 E_VALIDATION, > 60 → 422 E_TEXT_LIMIT. */
export function projectName(raw: string): string {
  const parsed = NamedBody.safeParse({ name: sanitiseLabel(raw) });
  if (!parsed.success) {
    throw appErrorFromZod(parsed.error, 'Project names are 1–60 characters');
  }
  return parsed.data.name;
}
