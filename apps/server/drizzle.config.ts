import { defineConfig } from 'drizzle-kit';

// `pnpm db:generate` writes the committed SQL migrations [GD-19]; it never connects to a database.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './src/db/migrations',
});
