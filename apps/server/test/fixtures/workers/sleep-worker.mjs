// A compute-pool worker for the pool tests: sleeps for the task's sleepMs, then returns an invalid result.
export function evaluate(task) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, task.input.sleepMs);
  return { valid: false, issues: [] };
}
