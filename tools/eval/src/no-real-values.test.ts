import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// PLT-12 · Deployment files are public: placeholders only (AGENTS.md, Platform §2.6). This scans what
// ships to the VM and to CI for real addresses, keys, certificates and filled-in secrets.
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const scanned = /^(infra\/|database\/init\/|scripts\/|\.github\/|\.env\.example$)/;

const files = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
  cwd: repoRoot,
  encoding: 'utf8',
})
  .stdout.split('\n')
  .filter((file) => scanned.test(file));

const allowedAddresses = new Set(['127.0.0.1', '0.0.0.0']);
const forbidden: [string, RegExp][] = [
  ['an API key', /\bsk-[A-Za-z0-9_-]{8,}/],
  ['the organiser gateway host', /cdsys/i],
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
/** D-50: the Crest gateway's public CA certificates are committed in this one file, by team decision. */
const certificateFiles = new Set(['infra/certs/crest-gateway-ca.pem']);
const certificate = /-----BEGIN [A-Z ]*CERTIFICATE-----/;
const secretKey = /(PASSWORD|SECRET|API_KEY|ACCESS_CODE)$/;

describe('no real values in deployment files', () => {
  it('scans the deployment files', () => {
    expect(files).toContain('infra/docker-compose.yml');
    expect(files).toContain('.env.example');
  });

  it.each(files)('%s', (file) => {
    const text = readFileSync(join(repoRoot, file), 'utf8');
    const problems: string[] = [];
    for (const address of text.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g) ?? []) {
      if (!allowedAddresses.has(address)) problems.push(`IP address ${address}`);
    }
    for (const [label, pattern] of forbidden) {
      if (pattern.test(text)) problems.push(label);
    }
    if (!certificateFiles.has(file) && certificate.test(text)) problems.push('a certificate');
    // Templates: a secret is empty or a <placeholder>.
    if (/(\.env\.example|\.example)$/.test(file)) {
      for (const line of text.split('\n')) {
        const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
        if (match && secretKey.test(match[1]!) && !/^(<[^>]*>)?$/.test(match[2]!)) {
          problems.push(`${match[1]} has a value`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});
