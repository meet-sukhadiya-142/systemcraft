import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { ENV_FILE } from './paths.js';

/** The root .env as key-value pairs; empty when the file does not exist. */
export function readEnvFile(path: string = ENV_FILE): Record<string, string> {
  if (!existsSync(path)) {
    return {};
  }
  return parseEnv(readFileSync(path, 'utf8')) as Record<string, string>;
}

/** .env values overridden by the process environment, the precedence of Node's `--env-file`. */
export function localEnv(): Record<string, string | undefined> {
  return { ...readEnvFile(), ...process.env };
}
