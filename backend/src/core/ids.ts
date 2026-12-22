import { randomBytes } from 'node:crypto';
import { BASE32_ALPHABET, ID_RANDOM_LENGTH, type IdPrefix } from '@systemcraft/domain';

/** A new ID: prefix + 16 random base32 characters (80 bits), CONTRACTS §2. */
export function newId(prefix: IdPrefix | 'req' | 'sid'): string {
  const bytes = randomBytes(ID_RANDOM_LENGTH);
  let id = `${prefix}_`;
  for (const byte of bytes) id += BASE32_ALPHABET[byte & 31];
  return id;
}
