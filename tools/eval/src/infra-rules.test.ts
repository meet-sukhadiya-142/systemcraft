import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// PLT-04, PLT-06 and PLT-12 rules for the committed infrastructure, checked without Docker (CI also renders the T1
// overlay with `docker compose … config`). No real host name, IP address, key or certificate is ever committed.

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const infra = join(repoRoot, 'infra');
const read = (name: string) => readFileSync(join(infra, name), 'utf8');

type Service = {
  image?: string;
  restart?: string;
  healthcheck?: { test: string[] | string };
  depends_on?: Record<string, { condition: string }>;
  extra_hosts?: string[];
  volumes?: string[];
  stop_grace_period?: string;
  env_file?: string;
};
const compose = (name: string) => parse(read(name)) as { services: Record<string, Service> };

describe('PLT-12: the committed infra/ files hold placeholders only', () => {
  const files = readdirSync(infra).filter((file) => !file.startsWith('.'));

  it.each(files)('%s names no IP address other than loopback', (file) => {
    const addresses = read(file).match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g) ?? [];
    expect(addresses.filter((address) => address !== '127.0.0.1')).toEqual([]);
  });

  it('compose.env.example has a placeholder for every value', () => {
    const lines = read('compose.env.example')
      .split('\n')
      .filter((line) => /^[A-Z_]+=/.test(line));
    expect(lines.map((line) => line.split('=')[0])).toEqual([
      'SITE_ADDRESS',
      'IMAGE',
      'POSTGRES_PASSWORD',
      'SYSTEMCRAFT_DB_PASSWORD',
      'GATEWAY_HOSTNAME',
      'GATEWAY_IP',
    ]);
    for (const line of lines) {
      expect(line.split('=')[1], line.split('=')[0]).toMatch(/^<.+>$/);
    }
  });
});

describe('PLT-12: the T1 overlay', () => {
  const t1 = compose('docker-compose.t1.yml').services;
  const text = read('docker-compose.t1.yml');

  it('fails fast, naming the variable, when IMAGE, SITE_ADDRESS or the gateway mapping is missing', () => {
    for (const name of ['IMAGE', 'SITE_ADDRESS', 'GATEWAY_HOSTNAME', 'GATEWAY_IP']) {
      expect(text).toContain(`\${${name}:?`);
    }
  });

  it('renders the gateway host mapping from compose.env and mounts the CA bundle read-only', () => {
    expect(t1['app']?.extra_hosts).toEqual([
      '${GATEWAY_HOSTNAME:?set GATEWAY_HOSTNAME in compose.env}:${GATEWAY_IP:?set GATEWAY_IP in compose.env}',
    ]);
    expect(t1['app']?.volumes).toContain(
      '/srv/systemcraft/secrets/gateway-ca.pem:/run/secrets/gateway-ca.pem:ro',
    );
    expect(t1['app']?.env_file).toBe('/srv/systemcraft/app.env');
  });

  it('restarts every long-running service unless stopped, with a health check on each', () => {
    const base = compose('docker-compose.yml').services;
    for (const name of ['db', 'app', 'caddy']) {
      expect(t1[name]?.restart ?? base[name]?.restart, name).toBe('unless-stopped');
      expect(t1[name]?.healthcheck ?? base[name]?.healthcheck, name).toBeDefined();
    }
    expect(t1['migrate']?.restart).toBe('no');
  });

  it('gates app on a successful migrate and caddy on a ready app (/readyz)', () => {
    expect(t1['app']?.depends_on).toMatchObject({
      db: { condition: 'service_healthy' },
      migrate: { condition: 'service_completed_successfully' },
    });
    expect(JSON.stringify(t1['app']?.healthcheck?.test)).toContain('/readyz');
    expect(t1['caddy']?.depends_on).toEqual({ app: { condition: 'service_healthy' } });
  });

  it('gives app a stop grace period above SHUTDOWN_GRACE_MS + 5 s (PLT-11)', () => {
    const seconds = Number(/^(\d+)s$/.exec(t1['app']?.stop_grace_period ?? '')?.[1]);
    expect(seconds).toBeGreaterThanOrEqual(10 + 5);
  });

  it('pins Caddy by digest and uses the approved certificate', () => {
    expect(t1['caddy']?.image).toMatch(/^caddy:2@sha256:[0-9a-f]{64}$/);
    expect(read('Caddyfile.t1')).toMatch(/^\s*tls \/certs\/site\.crt \/certs\/site\.key$/m);
  });
});

describe('PLT-06: the preview overlay', () => {
  const preview = compose('docker-compose.preview.yml').services;

  it('has no gateway mapping and no CA mount (simulated AI only)', () => {
    expect(preview['app']?.extra_hosts).toBeUndefined();
    expect(JSON.stringify(preview)).not.toContain('gateway-ca');
  });

  it('waits for a ready app before Caddy, which never buffers server-sent events', () => {
    expect(preview['caddy']?.depends_on).toEqual({ app: { condition: 'service_healthy' } });
    expect(read('Caddyfile')).toMatch(/flush_interval -1/);
  });
});

describe('PLT-04: the base stack and the image', () => {
  const base = compose('docker-compose.yml').services;

  it('publishes no port, creates the least-privilege role and runs the migrate command once', () => {
    for (const service of Object.values(base)) {
      expect(service).not.toHaveProperty('ports');
    }
    expect(base['db']?.volumes).toContain('../database/init:/docker-entrypoint-initdb.d:ro');
    expect(base['migrate']).toMatchObject({ restart: 'no' });
    expect(read('docker-compose.yml')).toContain("command: ['node', 'dist/core/migrate.js']");
  });

  it('builds a non-root runtime on the Node major of .nvmrc, pinned by digest, with a /healthz HEALTHCHECK', () => {
    const dockerfile = read('Dockerfile');
    const nvmrc = readFileSync(join(repoRoot, '.nvmrc'), 'utf8').trim();
    expect(dockerfile).toMatch(new RegExp(`node:${nvmrc}\\.\\d+\\.\\d+-slim@sha256:[0-9a-f]{64}`));
    expect(dockerfile).toMatch(/^USER node$/m);
    expect(dockerfile).toMatch(/HEALTHCHECK[\s\S]*\/healthz/);
    expect(dockerfile).toContain('pnpm bundles:manifest --check');
  });
});
