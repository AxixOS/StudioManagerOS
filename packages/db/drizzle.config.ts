import { defineConfig } from 'drizzle-kit';

// Used only to GENERATE migration files from the schema. Applying them is the
// pipeline's job (`pnpm db:migrate`), so no database credentials appear here.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './migrations',
});
