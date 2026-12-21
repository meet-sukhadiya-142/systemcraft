import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The repository root (tools/setup/src → ../../..). */
export const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const ENV_FILE = join(REPO_ROOT, '.env');
