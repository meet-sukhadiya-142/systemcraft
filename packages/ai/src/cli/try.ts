import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { base32Lower, LlmFixtureIndex, sha256Hex } from '@systemcraft/domain';
import {
  createFixtureTransport,
  createLlmClient,
  fixtureFileReader,
  liveSetup,
  LlmConfigError,
  loadLlmConfig,
  ratesFor,
  routeFor,
  type CreateChatClient,
  type LlmClientDeps,
  type LlmConfig,
} from '@systemcraft/llm';
import {
  InMemoryBudgetLedger,
  InMemoryLlmCache,
  InMemoryLlmSpans,
  InMemoryPromptStore,
} from '@systemcraft/llm/test-support';
import { EXTRACT_PROMPT_VERSION, extractRequirement } from '../tasks/extract.js';

// `pnpm llm:try "<requirement>"`: one extraction (E3-D1-04) through LLMClient with the transport and provider .env
// selects (packages/llm config.ts), so the same code path can be tried on fixtures, on OpenAI and later on the gateway:
// - LLM_TRANSPORT=fixture answers from fixtures/llm and never calls a model;
// - LLM_TRANSPORT=direct with LLM_PROVIDER=openai calls the public OpenAI API with your own key (APP_ENV=local);
// - LLM_PROVIDER=crest is refused here: a gateway call spends the team's shared $10, must reserve in the shared
//   PostgreSQL ledger (E4-D3-03), and the organiser SOP allows no manual prompt outside it. The probe tool
//   (E3-PROBE-01) and the server's job runner (E4-D3-01) make those calls.
// The ledger, spans, prompt records and cache are in memory for this one process.

/** The capability vocabulary until knowledge v1 (E4-D2-04) provides it: the IDs the fixture library uses. */
export const DEFAULT_CAPABILITIES = [
  'admission_control',
  'async_notifications',
  'async_order_processing',
  'batch_ingestion',
  'bookings',
  'idempotent_payments',
  'no_data_loss',
  'read_caching',
  'stream_ingestion',
];

const FIXTURES = new URL('../../../../fixtures/llm/', import.meta.url);

const USAGE = `Usage: pnpm llm:try "<requirement text>" [--fixture <scenarioId>] [--capabilities a,b,c]

Runs the extraction task once through the transport and provider your .env selects:
  LLM_TRANSPORT=fixture                         fixtures/llm, no model call (default locally)
  LLM_TRANSPORT=direct LLM_PROVIDER=openai      the OpenAI API with your OPENAI_API_KEY and OPENAI_MODEL_ROUTES
--fixture names a fixtures/llm/extract scenario instead of matching the text's hash.
`;

export type TryIo = {
  out: (text: string) => void;
  err: (text: string) => void;
  /** Tests inject a fake OpenAI SDK client; otherwise the real one is used. */
  createClient?: CreateChatClient;
};

type TryArgs =
  | { kind: 'run'; text: string; fixture: string | null; capabilities: string[] }
  | { kind: 'help' }
  | { kind: 'error'; message: string };

export function parseTryArgs(argv: readonly string[]): TryArgs {
  const words: string[] = [];
  let fixture: string | null = null;
  let capabilities = DEFAULT_CAPABILITIES;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? '';
    if (arg === '--help' || arg === '-h') return { kind: 'help' };
    if (arg === '--fixture' || arg === '--capabilities') {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) {
        return { kind: 'error', message: `${arg} needs a value` };
      }
      index += 1;
      if (arg === '--fixture') fixture = value;
      else capabilities = value.split(',').filter((id) => id !== '');
    } else if (arg.startsWith('--')) {
      return { kind: 'error', message: `Unknown option ${arg}` };
    } else {
      words.push(arg);
    }
  }
  const text = words.join(' ').trim();
  if (text === '') return { kind: 'error', message: 'Give the requirement text to extract' };
  return { kind: 'run', text, fixture, capabilities };
}

/** What the server does at submission (DEV-4 §3.5): the normalised text's hash names the fixture scenario. */
export function fixtureTagFor(text: string): string {
  const index = LlmFixtureIndex.parse(
    JSON.parse(readFileSync(new URL('index.json', FIXTURES), 'utf8')),
  );
  const key = `text:${sha256Hex(text.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase())}`;
  return `fixture:${index[key] ?? 'unknown'}`;
}

function newId(prefix: 'prj' | 'clr'): string {
  return `${prefix}_${base32Lower(randomBytes(10))}`;
}

function usd(microUsd: number | null): string {
  return microUsd === null ? 'unknown' : `$${(microUsd / 1_000_000).toFixed(6)}`;
}

export async function runTry(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  io: TryIo,
): Promise<number> {
  const args = parseTryArgs(argv);
  if (args.kind === 'help') {
    io.out(USAGE);
    return 0;
  }
  if (args.kind === 'error') {
    io.err(`${args.message}\n\n${USAGE}`);
    return 2;
  }
  let config: LlmConfig;
  try {
    config = loadLlmConfig(env);
  } catch (error) {
    if (error instanceof LlmConfigError) {
      io.err(`${error.message}\n`);
      return 2;
    }
    throw error;
  }
  const projectId = newId('prj');
  let deps: Pick<LlmClientDeps, 'transport' | 'routes' | 'rates'>;
  let tags: string[];
  if (config.transport === 'fixture') {
    deps = {
      transport: createFixtureTransport({ read: fixtureFileReader(FIXTURES) }),
      routes: {},
      rates: ratesFor('crest'),
    };
    tags = [args.fixture === null ? fixtureTagFor(args.text) : `fixture:${args.fixture}`];
  } else if (config.provider === 'crest') {
    io.err(
      'LLM_PROVIDER=crest is not tried from here: a gateway call spends the team budget and must reserve in the ' +
        'shared ledger (E4-D3-03); the organiser SOP allows no manual prompt outside it. Use the probe tool on the ' +
        'approved probe machine, or LLM_PROVIDER=openai with your own key on APP_ENV=local.\n',
    );
    return 2;
  } else if (args.fixture !== null) {
    io.err('--fixture applies to LLM_TRANSPORT=fixture only\n');
    return 2;
  } else {
    const setup = liveSetup(
      config,
      io.createClient === undefined ? {} : { createClient: io.createClient },
    );
    deps = { transport: setup.transport, routes: setup.routes, rates: setup.rates };
    tags = ['llm:try'];
  }
  const ledger = new InMemoryBudgetLedger();
  const spans = new InMemoryLlmSpans();
  const client = createLlmClient({
    environment: env['APP_ENV'] ?? 'local',
    scope: { projectId, jobId: null, attempt: null },
    ...deps,
    ledger,
    spans,
    prompts: new InMemoryPromptStore(),
    cache: new InMemoryLlmCache(),
  });
  const target =
    config.transport === 'fixture'
      ? `fixture (${tags.join(', ')})`
      : `${config.provider} · model ${routeFor(config.routes, 'extract')?.primary ?? 'none (E_ROUTE_UNAVAILABLE)'}`;
  io.out(`transport ${config.transport} · ${target} · prompt ${EXTRACT_PROMPT_VERSION}\n`);

  const outcome = await extractRequirement(
    {
      text: args.text,
      projectId,
      tags,
      capabilityIds: args.capabilities,
      answers: null,
      profile: null,
      requiredInputs: [],
      clarificationId: newId('clr'),
    },
    { llm: client },
  );
  if (outcome.status === 'rejected') {
    io.err(`rejected before dispatch: ${outcome.code}\n`);
    return 1;
  }
  const { llm } = outcome;
  const tokens =
    llm.usage === null ? 'no usage' : `${llm.usage.inputTokens} in / ${llm.usage.outputTokens} out`;
  const source = ledger.rows.at(-1)?.meta?.costSource ?? null;
  io.out(
    `status ${llm.status} · origin ${llm.origin} · attempt ${llm.attempt} · ${tokens} · cost ${usd(llm.costMicroUsd)}` +
      `${source === null ? '' : ` (${source})`}\n`,
  );
  if (outcome.status === 'failed') {
    const code = llm.status === 'ok' ? '' : llm.code;
    io.err(
      `the model call ended ${llm.status}: ${code}\n` +
        (code === 'E_FIXTURE_MISSING'
          ? 'No fixture answers this text: pass --fixture <scenarioId> (see fixtures/llm/extract/).\n'
          : ''),
    );
    return 1;
  }
  const served = spans.spans.at(-1)?.llm?.model ?? null;
  io.out(
    `${served === null ? '' : `served by ${served}\n`}RequirementSpec:\n${JSON.stringify(outcome.spec, null, 2)}\n`,
  );
  const { g0 } = outcome;
  io.out(
    `G0: ${g0.status}\n${JSON.stringify({ resolved: g0.resolved, assumed: g0.assumed, missing: g0.missing, clarification: g0.clarification }, null, 2)}\n`,
  );
  return 0;
}
