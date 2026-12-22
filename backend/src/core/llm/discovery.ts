import {
  checkConnection,
  type CheckResult,
  type ProviderConfig,
  type Routes,
} from '@systemcraft/llm';

// Module 09 §2.3 discovery: checks the routed models against GET /v1/models. Never stops the server;
// retries while the check fails or a routed model is missing. Logs reasons and model names, never the origin or key.

export interface AiStatus {
  /** null in simulated (fixture) mode; false until every routed primary is listed. */
  routesVerified(): boolean | null;
  /** Effective routes after discovery; null until a check succeeded or in simulated mode. */
  routes(): Routes | null;
  stop(): void;
}

interface Log {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
}

export const simulatedAiStatus: AiStatus = {
  routesVerified: () => null,
  routes: () => null,
  stop: () => {},
};

/** Call `start()` once the logger exists (after the app is built). */
export function createDiscovery(
  provider: ProviderConfig,
  options: { retryMs: number; log: () => Log; check?: typeof checkConnection },
): AiStatus & { start(): Promise<void> } {
  const check = options.check ?? checkConnection;
  let verified = false;
  let routes: Routes | null = null;
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;

  const report = (result: CheckResult) => {
    if (result.ok) {
      verified = result.verified;
      routes = result.routes;
      const fields = {
        models: result.models.length,
        missing: result.missing,
        ms: result.latencyMs,
      };
      if (result.verified) options.log().info(fields, 'llm routes verified');
      else options.log().warn(fields, 'llm routed models missing; using fallbacks or blocking');
    } else {
      verified = false;
      const { reason, status, code } = result;
      options.log().warn({ reason, status, code }, 'llm discovery failed; AI profiles blocked');
    }
  };

  const run = async () => {
    report(await check(provider));
    if (!verified && !stopped) timer = setTimeout(() => void run(), options.retryMs).unref();
  };
  return {
    start: run,
    routesVerified: () => verified,
    routes: () => routes,
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
