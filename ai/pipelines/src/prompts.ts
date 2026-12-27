import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type LlmCallRequest,
  sha256Hex,
  TASK_IDS,
  TASK_OUTPUT_SCHEMA,
  type TaskId,
} from '@systemcraft/domain';
import { z } from 'zod';

// AIA-FR-22: prompts are versioned files, `prompts/<task>@vN.md`. The file is the system message; everything that
// changes per call travels in the user message, as JSON inside one delimited data block.

export type PromptMessages = Pick<LlmCallRequest<unknown>, 'messages'> & { promptVersion: string };
export interface PromptLibrary {
  /** SHA-256 of the prompt files in use, so a server refuses files its release was not built with. */
  digest: string;
  /** The latest version of the task's prompt with its data. Throws if the task has no prompt file. */
  build(task: TaskId, data: Readonly<Record<string, unknown>>): PromptMessages;
}

const FILE = /^([a-z_]+)@v([1-9]\d*)\.md$/;
const SCHEMA_SLOT = '{{OUTPUT_SCHEMA}}';

/** `<` is escaped, so no text inside can close the block. */
export const dataBlock = (data: Readonly<Record<string, unknown>>): string =>
  `<data>\n${JSON.stringify(data).replaceAll('<', '\\u003c')}\n</data>`;

/** Reads the prompt files once, at start-up. The caller knows where they are: a bundled server is elsewhere. */
export function loadPrompts(directory: string): PromptLibrary {
  const latest = new Map<string, { version: number; text: string; system: string }>();
  for (const file of readdirSync(directory)) {
    const match = FILE.exec(file);
    const task = TASK_IDS.find((id) => id === match?.[1]);
    if (!match || !task) throw new Error(`${file} is not a prompt file (<task>@vN.md)`);
    const version = Number(match[2]);
    if (version <= (latest.get(task)?.version ?? 0)) continue;
    const schema = JSON.stringify(z.toJSONSchema(TASK_OUTPUT_SCHEMA[task], { io: 'output' }));
    const text = readFileSync(join(directory, file), 'utf8');
    if (!text.includes(SCHEMA_SLOT)) throw new Error(`${file} has no ${SCHEMA_SLOT}`);
    latest.set(task, { version, text, system: text.replace(SCHEMA_SLOT, () => schema) });
  }
  const files = [...latest].sort(([a], [b]) => (a < b ? -1 : 1));
  return {
    digest: sha256Hex(files.map(([t, p]) => `${t}@v${p.version}\n${p.text}`).join('\n')),
    build(task, data) {
      const prompt = latest.get(task);
      if (!prompt) throw new Error(`No prompt file for ${task}`);
      return {
        promptVersion: `${task}@v${prompt.version}`,
        messages: [
          { role: 'system', content: prompt.system },
          { role: 'user', content: dataBlock(data) },
        ],
      };
    },
  };
}
