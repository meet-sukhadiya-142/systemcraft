import { ping } from './ping.js';

// Pool tasks by name. Module 03 adds `evaluate`, module 12 `scenarioSet` and `enumerate`.
export const tasks = { ping } satisfies Record<string, (input: never) => unknown>;
export type TaskName = keyof typeof tasks;
