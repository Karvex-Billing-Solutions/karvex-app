import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';

// Integration tests against the isolated local PostgreSQL used by `npm run test:db` (never a Supabase project).
// Windows: the same folder can be seen as d:\ and D:\, which loads Vitest twice. Use one spelling.
const root = process.cwd().replace(/^[a-z]:/, (d) => d.toUpperCase());

export default defineConfig({
  root,
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)).replace(/^[a-z]:/, (d) => d.toUpperCase()) } },
  test: {
    include: ['tests/integration/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['tests/integration/setup.ts'],
    testTimeout: 60_000,
    hookTimeout: 180_000,
    fileParallelism: false,
  },
});
