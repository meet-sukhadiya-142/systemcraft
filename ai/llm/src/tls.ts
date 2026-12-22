import { readFileSync } from 'node:fs';
import { createSecureContext, rootCertificates } from 'node:tls';
import { Agent, fetch as undiciFetch } from 'undici';

// Trust store for the endpoint: Node's root certificates plus the LLM_CA_BUNDLE files (Crest CA, corporate root).
// Passing `ca` alone would replace the default roots, so they are always included. Verification is never disabled.

export class CaBundleError extends Error {
  constructor(readonly index: number) {
    super(`LLM_CA_BUNDLE entry ${index + 1} is not a readable PEM certificate file`);
    this.name = 'CaBundleError';
  }
}

/** Reads and parses each PEM file; throws CaBundleError naming the entry, never its contents. */
export function readCaBundle(files: string[]): string[] {
  return files.map((file, index) => {
    try {
      const pem = readFileSync(file, 'utf8');
      if (!pem.includes('-----BEGIN CERTIFICATE-----')) throw new Error('no certificate');
      createSecureContext({ ca: pem });
      return pem;
    } catch {
      throw new CaBundleError(index);
    }
  });
}

/** A `fetch` for the SDK whose trust store includes the extra CAs; undefined means the SDK default. */
export function createTrustedFetch(files: string[]): typeof fetch | undefined {
  if (files.length === 0) return undefined;
  const dispatcher = new Agent({ connect: { ca: [...rootCertificates, ...readCaBundle(files)] } });
  return ((input: Parameters<typeof undiciFetch>[0], init?: Parameters<typeof undiciFetch>[1]) =>
    undiciFetch(input, { ...init, dispatcher })) as unknown as typeof fetch;
}
