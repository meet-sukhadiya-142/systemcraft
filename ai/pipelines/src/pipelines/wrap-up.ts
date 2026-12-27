import type { JobContext } from '@systemcraft/domain';

/** The value, or null once the job is asked to wrap up. Whatever was reached before then still counts. */
export function beforeWrapUp<T>(work: Promise<T>, signal: JobContext['signal']): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const stop = () => resolve(null);
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop);
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}
