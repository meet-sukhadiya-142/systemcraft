import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// PLATFORM §13.5 "Storage" (KEY-02): a workspace key is sealed with AES-256-GCM under the deployment's
// key-encryption key, with a fresh 12-byte nonce per write. The workspace, the credential, the provider type
// and the endpoint are the associated data, so a ciphertext copied to another row, workspace or endpoint
// does not open. Node's built-in crypto only; no dependency.

const NONCE_BYTES = 12;
const TAG_BYTES = 16;

export interface SealBinding {
  workspaceId: string;
  credentialId: string;
  provider: string;
  endpoint: string;
}

export interface Sealed {
  /** The ciphertext followed by its 16-byte authentication tag. */
  ciphertext: Buffer;
  nonce: Buffer;
}

const aad = (b: SealBinding) =>
  Buffer.from(
    JSON.stringify([
      'systemcraft/provider-key/v1',
      b.workspaceId,
      b.credentialId,
      b.provider,
      b.endpoint,
    ]),
  );

export function sealKey(kek: Buffer, binding: SealBinding, apiKey: string): Sealed {
  if (kek.length !== 32) throw new RangeError('The key-encryption key must be 32 bytes.');
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', kek, nonce, { authTagLength: TAG_BYTES });
  cipher.setAAD(aad(binding));
  const body = Buffer.concat([cipher.update(apiKey, 'utf8'), cipher.final()]);
  return { ciphertext: Buffer.concat([body, cipher.getAuthTag()]), nonce };
}

/** The key, or null when the ciphertext, its binding or the KEK does not match (never throws on a bad row). */
export function openKey(kek: Buffer, binding: SealBinding, sealed: Sealed): string | null {
  if (kek.length !== 32 || sealed.nonce.length !== NONCE_BYTES) return null;
  if (sealed.ciphertext.length <= TAG_BYTES) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', kek, sealed.nonce, {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(aad(binding));
    decipher.setAuthTag(sealed.ciphertext.subarray(sealed.ciphertext.length - TAG_BYTES));
    const body = sealed.ciphertext.subarray(0, sealed.ciphertext.length - TAG_BYTES);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}
