import { readFileSync } from 'node:fs';
import { defaultRawBundles, loadBundles } from '@systemcraft/catalog';
import {
  architectureDocSchema,
  type ArchitectureDoc,
  type Bundles,
  type LlmCallRequest,
  llmFixtureSchema,
  type LlmPort,
} from '@systemcraft/domain';

const loaded = loadBundles(defaultRawBundles());
if (!loaded.ok) throw new Error('bundles failed to load');
export const bundles: Bundles = loaded.bundles;

const domain = new URL('../../../core/domain/fixtures/api/', import.meta.url);
export const apiFixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(name, domain), 'utf8'));

export const SYSTEMS = ['i1', 'b3', 'b4', 'b5', 'b6'] as const;
export type SystemId = (typeof SYSTEMS)[number];
export const seed = (id: SystemId): ArchitectureDoc =>
  architectureDocSchema.parse(apiFixture(`architecture-doc.${id}.json`));

const fixtures = new URL('../../fixtures/', import.meta.url);

/** An `LlmPort` that answers with a scenario's committed fixtures in order, and keeps every request. */
export function fixtureLlm(scenario: string) {
  const requests: LlmCallRequest<unknown>[] = [];
  const count = new Map<string, number>();
  const llm: LlmPort = {
    async call(request) {
      requests.push(request);
      const attempt = (count.get(request.task) ?? 0) + 1;
      count.set(request.task, attempt);
      const { status, response, usage } = llmFixtureSchema.parse(
        JSON.parse(
          readFileSync(new URL(`${request.task}/${scenario}/${attempt}.json`, fixtures), 'utf8'),
        ),
      );
      const meta = { origin: 'fixture', cached: false, attempt, costMicroUsd: 0 } as const;
      const used = usage && { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens };
      if (status !== 'ok') return { ...meta, usage: used, status, code: `E_TEST_${status}` };
      const parsed = request.schema.safeParse(response);
      return parsed.success
        ? { ...meta, usage: used, status: 'ok', value: parsed.data }
        : { ...meta, usage: used, status: 'invalid', code: 'E_TEST_invalid' };
    },
  };
  return { llm, requests };
}
