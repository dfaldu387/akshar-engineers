import { defineConfig } from 'drizzle-kit';

/** Master admin tables (schema `platform`). The ERP tables of the companies use drizzle.config.ts. */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/platform-schema.ts',
  out: '../../database/platform-migrations',
  schemaFilter: ['platform'],
  dbCredentials: {
    url: process.env.DATABASE_URL ?? '',
  },
  strict: true,
  verbose: true,
});
