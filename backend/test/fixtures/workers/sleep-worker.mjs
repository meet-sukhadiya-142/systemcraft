// A compute-pool worker for the pool tests: sleeps for the task's sleepMs, then answers like the real worker
// (core/compute/worker.ts): an invalid result, or, with `unavailable`, the engine's "no canonical result".
export function evaluate(task) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, task.input.sleepMs);
  return task.input.unavailable === true
    ? { kind: 'unavailable', message: 'no canonical result for this input' }
    : { kind: 'result', result: { valid: false, issues: [] } };
}
