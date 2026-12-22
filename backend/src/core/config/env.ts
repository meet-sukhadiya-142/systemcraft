// Minimal environment parsing for the server skeleton. PLT-05 replaces it with the full Zod rules of
// Platform §2.5; until then this is still the only place that reads process.env.
const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace'] as const;
type LogLevel = (typeof LOG_LEVELS)[number];

export interface Env {
  appEnv: string;
  port: number;
  host: string;
  logLevel: LogLevel;
  databaseUrl: string | undefined;
}

export function readEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const appEnv = source.APP_ENV ?? 'local';
  const port = Number(source.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer from 1 to 65535.');
  }
  const logLevel = (source.LOG_LEVEL ?? 'info') as LogLevel;
  if (!LOG_LEVELS.includes(logLevel)) {
    throw new Error(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}.`);
  }
  return {
    appEnv,
    port,
    // Locally only this machine can connect; in a container the port must be reachable.
    host: appEnv === 'local' ? 'localhost' : '0.0.0.0',
    logLevel,
    databaseUrl: source.DATABASE_URL || undefined,
  };
}
