// D5 · Readiness registry: the kernel registers db, migrations and bundles; modules add their own
// checks (module 08: jobRunner, ledgerOpening) without the kernel importing them.

export type CheckResult = 'ok' | (string & {});
export type ReadinessCheck = () => Promise<CheckResult> | CheckResult;

export interface Readiness {
  register: (name: string, check: ReadinessCheck, timeoutMs?: number) => void;
  run: () => Promise<{ ready: boolean; checks: Record<string, CheckResult> }>;
}

export function createReadiness(): Readiness {
  const checks = new Map<string, { check: ReadinessCheck; timeoutMs: number }>();

  const runOne = async ({ check, timeoutMs }: { check: ReadinessCheck; timeoutMs: number }) => {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<CheckResult>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), timeoutMs);
    });
    try {
      return await Promise.race([Promise.resolve().then(check), timeout]);
    } catch {
      return 'error';
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    register(name, check, timeoutMs = 2000) {
      if (checks.has(name)) throw new Error(`Readiness check "${name}" is already registered`);
      checks.set(name, { check, timeoutMs });
    },
    async run() {
      const entries = await Promise.all(
        [...checks].map(async ([name, entry]) => [name, await runOne(entry)] as const),
      );
      return {
        ready: entries.every(([, result]) => result === 'ok'),
        checks: Object.fromEntries(entries),
      };
    },
  };
}
