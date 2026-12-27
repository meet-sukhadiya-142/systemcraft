import type { MessagePort } from 'node:worker_threads';
import { threadBundles } from './tasks/bundles.js';
import { type TaskName, tasks } from './tasks/index.js';

// One Piscina worker thread. `started` tells the pool that the task itself begins: starting the thread and loading its
// bundles are over by then, so neither counts towards the task's time limit.
export default function run({
  task,
  input,
  started,
}: {
  task: TaskName;
  input: unknown;
  started: MessagePort;
}): unknown {
  const handler = tasks[task] as ((input: unknown) => unknown) | undefined;
  if (!handler) throw new Error(`Unknown compute task "${String(task)}"`);
  threadBundles();
  started.postMessage(null);
  started.close();
  return handler(input);
}
