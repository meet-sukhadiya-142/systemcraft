import pino, { type Logger, type LoggerOptions } from 'pino';

/** REPO-AND-STANDARDS §9: never log secrets, cookies, prompts or user text. */
export const REDACT_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
  '*.accessCode',
  '*.apiKey',
  '*.LLM_API_KEY',
  '*.LLM_API_KEY_DEMO',
  '*.SESSION_SECRET',
  '*.DATABASE_URL',
  '*.password',
  '*.messages',
  '*.prompt',
  '*.rawResponse',
  '*.requirement',
  '*.question',
];

export function loggerOptions(level: string): LoggerOptions {
  return {
    level,
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    timestamp: pino.stdTimeFunctions.isoTime,
  };
}

export function createLogger(level = 'info'): Logger {
  return pino(loggerOptions(level));
}
