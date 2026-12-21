import { readFile } from 'node:fs/promises';
import { LlmFixture } from '@systemcraft/domain';
import {
  NO_PROXY_HEADERS,
  type PreparedRequest,
  type Transport,
  type TransportOutcome,
  type TransportRequest,
} from '../port.js';
import { utf8Bytes } from '../tokens.js';

// GD-8 fixture transport (DEV-3 §4): synthetic responses from fixtures/llm/<task>/<scenarioId>/<attempt>.json. The job
// names its scenario through the `fixture:<scenarioId>` tag the server sets from fixtures/llm/index.json. An unmatched
// request is E_FIXTURE_MISSING; this transport has no way to reach the gateway, so it can never fall back to `direct`.

export const FIXTURE_TAG_PREFIX = 'fixture:';
export const FIXTURE_MODEL = 'fixture';
const UNKNOWN_SCENARIO = 'unknown';

/** Reads a fixture file's text, or null when it does not exist. */
export type ReadFixture = (relativePath: string) => Promise<string | null>;

export function fixtureFileReader(root: URL): ReadFixture {
  return async (relativePath) => {
    try {
      return await readFile(new URL(relativePath, root), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  };
}

export function scenarioIdFromTags(tags: readonly string[]): string | null {
  const tag = tags.find((candidate) => candidate.startsWith(FIXTURE_TAG_PREFIX));
  const scenarioId = tag?.slice(FIXTURE_TAG_PREFIX.length) ?? null;
  return scenarioId === null || scenarioId === UNKNOWN_SCENARIO || scenarioId === ''
    ? null
    : scenarioId;
}

const missing: TransportOutcome = {
  kind: 'error',
  code: 'E_FIXTURE_MISSING',
  retryable: false,
  retryAfterMs: null,
  proxy: NO_PROXY_HEADERS,
};

/**
 * `<attempt>` counts the calls this client sends for one task and scenario (1, 2, …), so a pipeline's repair after an
 * invalid answer reads the next file. One transport serves one job, as the server builds the client per job.
 */
export function createFixtureTransport(options: { read: ReadFixture }): Transport {
  const sent = new Map<string, number>();

  async function answer(request: TransportRequest): Promise<TransportOutcome> {
    const scenarioId = scenarioIdFromTags(request.tags);
    if (scenarioId === null) return missing;
    const key = `${request.task}/${scenarioId}`;
    const attempt = (sent.get(key) ?? 0) + 1;
    sent.set(key, attempt);
    const text = await options.read(`${key}/${attempt}.json`);
    if (text === null) return missing;
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return missing;
    }
    const fixture = LlmFixture.safeParse(raw);
    if (
      !fixture.success ||
      fixture.data.match.task !== request.task ||
      fixture.data.match.scenarioId !== scenarioId ||
      fixture.data.match.promptVersion !== request.promptVersion
    ) {
      return missing;
    }
    const { status, response, usage } = fixture.data;
    switch (status) {
      case 'ok':
      case 'invalid':
        return {
          kind: 'completion',
          content: response,
          finish: 'stop',
          usage,
          proxy: NO_PROXY_HEADERS,
        };
      case 'incomplete':
        return {
          kind: 'completion',
          content: response,
          finish: 'length',
          usage,
          proxy: NO_PROXY_HEADERS,
        };
      case 'refused':
        return { kind: 'refusal', usage, proxy: NO_PROXY_HEADERS };
      case 'error':
        return {
          kind: 'error',
          code: 'E_GATEWAY_UNAVAILABLE',
          retryable: false,
          retryAfterMs: null,
          proxy: NO_PROXY_HEADERS,
        };
    }
  }

  return {
    origin: 'fixture',
    revision: ({ tags }) => `fixture:${scenarioIdFromTags(tags) ?? UNKNOWN_SCENARIO}`,
    prepare(request): PreparedRequest {
      const body = JSON.stringify({
        model: FIXTURE_MODEL,
        task: request.task,
        promptVersion: request.promptVersion,
        messages: request.messages,
        schema: request.schemaName,
        maxTokens: request.outputCap,
      });
      return { body, requestBytes: utf8Bytes(body), send: () => answer(request) };
    },
  };
}
