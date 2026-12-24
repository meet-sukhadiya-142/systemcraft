import { evaluate } from './evaluate.js';
import { ping } from './ping.js';
import { scenarioSet } from './scenario-set.js';
import { certify, search } from './search.js';

// Pool tasks by name.
export const tasks = { certify, evaluate, ping, scenarioSet, search } satisfies Record<
  string,
  (input: never) => unknown
>;
export type TaskName = keyof typeof tasks;
