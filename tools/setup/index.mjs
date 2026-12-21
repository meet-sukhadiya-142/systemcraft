// The setup tool (PLT-13): plain Node with built-ins only, because it runs before dependencies are installed, and the
// same on macOS, Linux and Windows. scripts/setup.sh and scripts/setup.ps1 provide the pinned Node and pnpm, then run it.
// Every step is skipped when already done, so it is safe to re-run; it resumes from the step that failed.
//
//   node tools/setup/index.mjs                 (never `pnpm setup`: that is pnpm's own command, which edits shell profiles)
//   node tools/setup/index.mjs --with-openai   also asks for your own OpenAI key (never the team's Crest key)
//
// It never changes global npm or pnpm settings, never disables TLS checks and never prints a secret: it says where
// generated values were written.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, X509Certificate } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TOOLCHAIN = join(ROOT, '.toolchain');
const ENV_FILE = join(ROOT, '.env');
const REGISTRY = 'https://registry.npmjs.org/';
const REGISTRY_HOST = 'registry.npmjs.org';
const WINDOWS = process.platform === 'win32';
const args = new Set(process.argv.slice(2));
const WITH_OPENAI = args.has('--with-openai');
const OPENAI_ROUTES =
  '{"fast":{"primary":"gpt-6-luna","fallback":null},"design":{"primary":"gpt-6.2-sol","fallback":null},"explain":{"primary":"gpt-6.2-sol","fallback":null},"critic":{"primary":"gpt-6.3-astra","fallback":null,"reasoningEffort":"medium"}}';

/** The environment every child process of the setup gets: the project-only registry, and any corporate root. */
const childEnv = { ...process.env };

class StepError extends Error {
  /** @param {string} message @param {string} fix */
  constructor(message, fix) {
    super(message);
    this.fix = fix;
  }
}

function step(title) {
  console.log(`\n▶ ${title}`);
}
function ok(text) {
  console.log(`  ✓ ${text}`);
}
function note(text) {
  console.log(`  · ${text}`);
}

/** @param {string} arg */
function quoteForCmd(arg) {
  return /^[\w@%+=:,./\\-]+$/.test(arg) ? arg : `"${arg.replaceAll('"', '""')}"`;
}

/** Runs a command with output captured. Windows runs npm and pnpm through their .cmd shims, so through cmd.exe. */
function capture(command, commandArgs) {
  const result = WINDOWS
    ? spawnSync([command, ...commandArgs].map(quoteForCmd).join(' '), {
        shell: true,
        env: childEnv,
        encoding: 'utf8',
        windowsHide: true,
      })
    : spawnSync(command, commandArgs, { env: childEnv, encoding: 'utf8' });
  return { code: result.status ?? 1, out: `${result.stdout ?? ''}`.trim() };
}

/** Runs a command with its output shown; resolves with the exit code. */
function runShown(command, commandArgs) {
  return new Promise((resolve, reject) => {
    const child = WINDOWS
      ? spawn([command, ...commandArgs].map(quoteForCmd).join(' '), {
          shell: true,
          env: childEnv,
          stdio: 'inherit',
          windowsHide: true,
          cwd: ROOT,
        })
      : spawn(command, commandArgs, { env: childEnv, stdio: 'inherit', cwd: ROOT });
    child.on('error', reject);
    child.on('close', (code) => resolve(code ?? 1));
  });
}

function checkRuntime() {
  step('1/7 Runtime');
  const wantedNode = readFileSync(join(ROOT, '.nvmrc'), 'utf8').trim();
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const wantedPnpm = String(pkg.packageManager ?? '').replace(/^pnpm@/, '');
  const nodeMajor = process.versions.node.split('.')[0];
  if (nodeMajor !== wantedNode) {
    throw new StepError(
      `Node ${process.versions.node} is running, but the project pins Node ${wantedNode}`,
      'Run ./scripts/setup.sh (macOS, Linux) or .\\scripts\\setup.ps1 (Windows): they install the pinned Node into .toolchain/',
    );
  }
  const pnpm = capture('pnpm', ['--version']);
  if (pnpm.code !== 0 || pnpm.out !== wantedPnpm) {
    throw new StepError(
      `pnpm ${wantedPnpm} is not on PATH`,
      'Run ./scripts/setup.sh (macOS, Linux) or .\\scripts\\setup.ps1 (Windows), then activate .toolchain/env.sh (env.ps1 on Windows)',
    );
  }
  ok(`Node ${process.versions.node}, pnpm ${pnpm.out}`);
}

function checkRegistry() {
  step('2/7 Public npm registry (this project only)');
  const npmRegistry = capture('npm', ['config', 'get', 'registry']).out;
  const pnpmRegistry = capture('pnpm', ['config', 'get', 'registry']).out;
  if (npmRegistry === REGISTRY && pnpmRegistry === REGISTRY) {
    ok(`npm and pnpm use ${REGISTRY}`);
    return;
  }
  // A mirror in the global config: override it for this project only, never with `npm config set`.
  mkdirSync(TOOLCHAIN, { recursive: true });
  writeFileSync(join(TOOLCHAIN, 'npmrc'), `registry=${REGISTRY}\n`);
  childEnv.npm_config_userconfig = join(TOOLCHAIN, 'npmrc');
  childEnv.npm_config_registry = REGISTRY;
  childEnv.pnpm_config_registry = REGISTRY;
  const fixed = capture('pnpm', ['config', 'get', 'registry']).out;
  if (fixed !== REGISTRY) {
    throw new StepError(
      'pnpm still does not use the public registry',
      `Set npm_config_userconfig, npm_config_registry and pnpm_config_registry to the public registry (REPO §2)`,
    );
  }
  ok(
    'Your npm config points at another registry (not shown); this project now uses the public one',
  );
  note(
    'Activate .toolchain/env.sh (env.ps1 on Windows) in new terminals so later installs use it too',
  );
}

/** True when Node's default roots verify registry.npmjs.org; the probe only connects and sends nothing. */
function probeRegistry(extraCa = []) {
  return new Promise((resolve) => {
    const socket = tls.connect(
      {
        host: REGISTRY_HOST,
        port: 443,
        servername: REGISTRY_HOST,
        ...(extraCa.length > 0 ? { ca: [...tls.rootCertificates, ...extraCa] } : {}),
        timeout: 15_000,
      },
      () => {
        resolve({ authorized: socket.authorized, error: socket.authorizationError ?? null });
        socket.end();
      },
    );
    socket.on('error', (error) =>
      resolve({ authorized: false, error: error.code ?? error.message }),
    );
    socket.on('timeout', () => {
      socket.destroy();
      resolve({ authorized: false, error: 'TIMEOUT' });
    });
  });
}

/** The top certificate the server presents (inspected only: no data is sent over this connection). */
function presentedChainTop() {
  return new Promise((resolve) => {
    const socket = tls.connect(
      { host: REGISTRY_HOST, port: 443, servername: REGISTRY_HOST, rejectUnauthorized: false },
      () => {
        let cert = socket.getPeerCertificate(true);
        const seen = new Set();
        while (
          cert?.issuerCertificate &&
          cert.issuerCertificate !== cert &&
          !seen.has(cert.fingerprint256)
        ) {
          seen.add(cert.fingerprint256);
          cert = cert.issuerCertificate;
        }
        socket.end();
        resolve(cert?.raw ? new X509Certificate(cert.raw) : null);
      },
    );
    socket.on('error', () => resolve(null));
  });
}

/** PEM certificates from the operating system's trust stores (read only). */
function osCertificates() {
  const pems = [];
  if (process.platform === 'darwin') {
    for (const keychain of [
      '/Library/Keychains/System.keychain',
      '/System/Library/Keychains/SystemRootCertificates.keychain',
    ]) {
      const out = spawnSync('security', ['find-certificate', '-a', '-p', keychain], {
        encoding: 'utf8',
      });
      pems.push(
        ...((out.stdout ?? '').match(
          /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g,
        ) ?? []),
      );
    }
  } else if (WINDOWS) {
    const script =
      'Get-ChildItem Cert:\\LocalMachine\\Root, Cert:\\CurrentUser\\Root | ForEach-Object { [Convert]::ToBase64String($_.RawData) }';
    const out = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], {
      encoding: 'utf8',
      windowsHide: true,
    });
    for (const line of (out.stdout ?? '').split(/\r?\n/)) {
      if (line.trim() !== '') {
        pems.push(
          `-----BEGIN CERTIFICATE-----\n${line
            .trim()
            .match(/.{1,64}/g)
            .join('\n')}\n-----END CERTIFICATE-----`,
        );
      }
    }
  } else {
    for (const bundle of [
      '/etc/ssl/certs/ca-certificates.crt',
      '/etc/pki/tls/certs/ca-bundle.crt',
    ]) {
      if (existsSync(bundle)) {
        pems.push(
          ...(readFileSync(bundle, 'utf8').match(
            /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g,
          ) ?? []),
        );
      }
    }
  }
  return pems;
}

async function checkCertificate() {
  step('3/7 TLS to the public registry (corporate certificate)');
  const pemFile = join(TOOLCHAIN, 'certs', 'corporate-root.pem');
  const existing = existsSync(pemFile) ? readFileSync(pemFile, 'utf8') : '';
  const first = await probeRegistry();
  if (first.authorized) {
    ok('Node trusts the registry with its default roots: no corporate certificate needed');
    return;
  }
  if (existing !== '' && (await probeRegistry([existing])).authorized) {
    childEnv.NODE_EXTRA_CA_CERTS = pemFile;
    ok('Using the corporate root exported earlier (.toolchain/certs/corporate-root.pem)');
    return;
  }
  const top = await presentedChainTop();
  if (top === null) {
    throw new StepError(
      `Cannot reach ${REGISTRY_HOST} (${first.error ?? 'connection failed'})`,
      'Check the network or VPN; never fall back to a mirror. If it persists, tell the team',
    );
  }
  const matches = osCertificates()
    .map((pem) => {
      try {
        return { pem, cert: new X509Certificate(pem) };
      } catch {
        return null;
      }
    })
    .filter(
      (entry) =>
        entry !== null &&
        entry.cert.ca &&
        (top.checkIssued(entry.cert) || top.fingerprint256 === entry.cert.fingerprint256),
    );
  if (matches.length === 0) {
    throw new StepError(
      `TLS to ${REGISTRY_HOST} fails (${first.error}) and no matching root is in the system trust store`,
      'Ask IT for the proxy root certificate (PEM) and save it as .toolchain/certs/corporate-root.pem; never disable TLS checks',
    );
  }
  const pem = `${matches.map((entry) => entry.pem).join('\n')}\n`;
  if (!(await probeRegistry([pem])).authorized) {
    throw new StepError(
      'The root found in the system store does not verify the registry',
      'Tell the team; never disable TLS checks or fall back to a mirror',
    );
  }
  mkdirSync(join(TOOLCHAIN, 'certs'), { recursive: true });
  writeFileSync(pemFile, pem);
  childEnv.NODE_EXTRA_CA_CERTS = pemFile;
  ok(
    "Exported the corporate root to .toolchain/certs/corporate-root.pem (added to Node's roots, never replacing them)",
  );
}

async function install() {
  step('4/7 Dependencies (pnpm install --frozen-lockfile)');
  const code = await runShown('pnpm', ['install', '--frozen-lockfile']);
  if (code !== 0) {
    throw new StepError(
      'pnpm install failed (see above)',
      'Check the network to the public registry, then run the setup again; never switch to a mirror',
    );
  }
  ok('Dependencies installed');
}

function portIsFree(port) {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen({ port, host: '127.0.0.1', exclusive: true }, () =>
      server.close(() => resolve(true)),
    );
  });
}

async function firstFreePort(from) {
  for (let port = from; port < from + 50; port += 1) {
    if (await portIsFree(port)) {
      return port;
    }
  }
  return null;
}

function secret(bytes) {
  return randomBytes(bytes).toString('base64url');
}

/** Replaces `KEY=…` (or a commented `# KEY=…`) lines, appending keys that are missing. */
function setLines(text, values) {
  let out = text;
  for (const [key, value] of Object.entries(values)) {
    const line = new RegExp(`^#?\\s*${key}=.*$`, 'm');
    out = line.test(out)
      ? out.replace(line, `${key}=${value}`)
      : `${out.trimEnd()}\n${key}=${value}\n`;
  }
  return out;
}

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (text) => {
      if (text.includes(question)) {
        process.stdout.write(text);
      }
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

async function openAiLines() {
  const key = await askHidden(
    '  Your own OpenAI API key (input hidden; never the team Crest key): ',
  );
  if (key === '') {
    throw new StepError(
      'No key entered',
      'Run the setup again with --with-openai and paste your key',
    );
  }
  const lines = {
    LLM_TRANSPORT: 'direct',
    LLM_BASE_URL: 'https://api.openai.com',
    LLM_API_KEY: key,
    LLM_MODEL_ROUTES: OPENAI_ROUTES,
    LLM_TOKEN_PARAM: 'max_completion_tokens',
    LLM_BUDGET_USD: '10',
  };
  if (existsSync(join(TOOLCHAIN, 'certs', 'corporate-root.pem'))) {
    lines.LLM_CA_BUNDLE = join(TOOLCHAIN, 'certs', 'corporate-root.pem');
  }
  return lines;
}

async function writeEnv() {
  step('5/7 Local configuration (.env)');
  if (existsSync(ENV_FILE)) {
    let text = readFileSync(ENV_FILE, 'utf8');
    if (WITH_OPENAI) {
      text = setLines(text, await openAiLines());
      writeFileSync(ENV_FILE, text, { mode: 0o600 });
      ok('Wrote your OpenAI settings into .env (LLM_TRANSPORT=direct); the key is not shown');
    } else {
      ok('.env exists; kept as it is (no new secrets)');
    }
    const values = parseEnv(text);
    const placeholders = Object.entries(values)
      .filter(([, value]) => value.startsWith('<'))
      .map(([key]) => key);
    if (placeholders.length > 0) {
      throw new StepError(
        `.env still has placeholders: ${placeholders.join(', ')}`,
        'Fill them in, or delete .env and run the setup again to generate them',
      );
    }
    return;
  }
  let text = readFileSync(join(ROOT, '.env.example'), 'utf8');
  const port = (await portIsFree(5432)) ? 5432 : await firstFreePort(5433);
  if (port === null) {
    throw new StepError(
      'No free port from 5432 to 5482 for the embedded PostgreSQL',
      'Free a port, then rerun',
    );
  }
  text = setLines(text, {
    APP_ACCESS_CODE: secret(18),
    SESSION_SECRET: randomBytes(32).toString('base64'),
    POSTGRES_PASSWORD: secret(18),
    SYSTEMCRAFT_DB_PASSWORD: secret(18),
    EMBEDDED_PG_PORT: String(port),
  });
  if (WITH_OPENAI) {
    text = setLines(text, await openAiLines());
  }
  writeFileSync(ENV_FILE, text, { mode: 0o600 });
  if (!WINDOWS) {
    chmodSync(ENV_FILE, 0o600);
  }
  ok(
    'Wrote .env with a new APP_ACCESS_CODE, SESSION_SECRET and database passwords (values not shown)',
  );
  note(
    'Read your access code with:  grep APP_ACCESS_CODE .env   (Windows: Select-String APP_ACCESS_CODE .env)',
  );
  if (port !== 5432) {
    note(
      `Port 5432 is in use (another PostgreSQL?), so the embedded database uses EMBEDDED_PG_PORT=${port}`,
    );
  }
}

async function prepareDatabase() {
  step('6/7 Database: embedded PostgreSQL 16 (or DATABASE_URL), migrations, samples');
  const code = await runShown('pnpm', ['exec', 'tsx', 'tools/setup/src/db-prepare-cli.ts']);
  if (code !== 0) {
    throw new StepError(
      'The database step failed (see the message above)',
      'Apply the fix shown, then run the setup again',
    );
  }
  ok('Database migrated and samples loaded');
}

async function doctor() {
  // `pnpm run doctor`, because a bare `pnpm doctor` runs pnpm's own built-in diagnostics instead of this project's.
  step('7/7 pnpm run doctor');
  const code = await runShown('pnpm', ['--silent', 'run', 'doctor']);
  if (code !== 0) {
    throw new StepError(
      'pnpm run doctor found a problem (see above)',
      'Apply the fix it prints, then run pnpm run doctor again',
    );
  }
}

async function main() {
  console.log('SystemCraft setup: every step is skipped when already done.');
  checkRuntime();
  checkRegistry();
  await checkCertificate();
  await install();
  await writeEnv();
  await prepareDatabase();
  await doctor();
  const activate = WINDOWS
    ? 'Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass; . .\\.toolchain\\env.ps1\n    (PowerShell; this terminal only)  or, in Command Prompt:  call .toolchain\\env.cmd'
    : '. ./.toolchain/env.sh';
  console.log(
    `\n✓ Setup complete. Next, in each new terminal activate the project's Node and pnpm:\n  ${activate}\nthen:\n  pnpm dev\n  open http://127.0.0.1:5173 (API on http://127.0.0.1:3000)`,
  );
}

main().catch((error) => {
  if (error instanceof StepError) {
    console.error(`\n✗ ${error.message}\n  Fix: ${error.fix}`);
  } else {
    console.error(`\n✗ ${error instanceof Error ? error.stack : String(error)}`);
  }
  process.exit(1);
});
