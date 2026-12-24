import { evaluate } from './evaluate.js';
import { ping } from './ping.js';
import { scenarioSet } from './scenario-set.js';

// Pool tasks by name.
export const tasks = { evaluate, ping, scenarioSet } satisfies Record<
  string,
  (input: never) => unknown
>;
export type TaskName = keyof typeof tasks;
