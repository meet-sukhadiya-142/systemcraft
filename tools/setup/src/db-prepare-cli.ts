import { prepareDatabase } from './db-prepare.js';
import { SetupError } from './embedded-db.js';
import { localEnv } from './env-file.js';

// Used by tools/setup/index.mjs (step 5): prepare the database with the .env just written.
prepareDatabase(localEnv()).then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(
      error instanceof SetupError
        ? `✗ ${error.message}\n  Fix: ${error.fix}`
        : `✗ ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  },
);
