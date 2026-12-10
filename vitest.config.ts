import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';

// Unit tests (no network, no database). Integration tests: vitest.integration.config.ts.
// Windows: the same folder can be seen as d:\ and D:\, which loads Vitest twice. Use one spelling.
const root = process.cwd().replace(/^[a-z]:/, (d) => d.toUpperCase());

export default defineConfig({
  root,
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)).replace(/^[a-z]:/, (d) => d.toUpperCase()) } },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
});
