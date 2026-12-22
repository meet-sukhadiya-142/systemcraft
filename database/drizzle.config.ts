import { defineConfig } from 'drizzle-kit';

// `pnpm db:generate` turns the schema files into SQL migrations; it needs no database.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './migrations',
  migrations: { schema: 'drizzle', table: '__drizzle_migrations' },
  strict: true,
});
