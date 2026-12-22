import { type TaskName, tasks } from './tasks/index.js';

// One Piscina worker thread. Bundles load here once per thread when module 02 ships them.
export default function run({ task, input }: { task: TaskName; input: unknown }): unknown {
  const handler = tasks[task] as ((input: unknown) => unknown) | undefined;
  if (!handler) throw new Error(`Unknown compute task "${String(task)}"`);
  return handler(input);
}
