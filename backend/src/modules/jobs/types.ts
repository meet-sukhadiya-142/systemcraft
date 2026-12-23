import type { schema } from '@systemcraft/db';
import type { JobInput } from '@systemcraft/domain';
import type { Owned } from './ownership.js';

/** Runs `fn` inside the attempt's ownership transaction (module 08 §2.3, finding 22). */
export type Own = <T>(fn: (owned: Owned) => Promise<T>) => Promise<T>;

/** A claimed job row, with its workspace and its parsed input. */
export type Claimed = typeof schema.jobs.$inferSelect & { workspaceId: string; input: JobInput };
