import { randomBytes } from 'node:crypto';
import { ID_PREFIXES, base32Lower, type IdKind } from '@systemcraft/domain';

/** CONTRACTS §2 [GD-11]: prefix + 16 lowercase base32 characters from 80 random bits. `bas_` is content-addressed. */
export function newId(kind: Exclude<IdKind, 'basis'>): string {
  return `${ID_PREFIXES[kind]}_${base32Lower(randomBytes(10))}`;
}

/** Request IDs are not stored entities, so their prefix is not in ID_PREFIXES. */
export function newRequestId(): string {
  return `req_${base32Lower(randomBytes(10))}`;
}
