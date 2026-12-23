import { evaluate } from './evaluate.js';
import { ping } from './ping.js';

// Pool tasks by name. Module 12 adds `scenarioSet` and `enumerate`.
export const tasks = { evaluate, ping } satisfies Record<string, (input: never) => unknown>;
export type TaskName = keyof typeof tasks;
