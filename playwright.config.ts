import { defineConfig, devices } from '@playwright/test';

// Build first: `npm run test:e2e` does both. End-to-end tests run the production build of the app against a mocked Supabase API (see tests/e2e/mock.ts).
// They test the browser side: routing, sign-in state, caching, error handling and double submits.
// Database rules are covered by the pgTAP and integration tests.
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  retries: 0,
  reporter: [['list']],
  use: { trace: 'retain-on-failure', ...devices['Desktop Chrome'] },
  webServer: [
    {
      command: 'npx vite preview --mode e2e --outDir dist-e2e --port 4173 --strictPort --host 127.0.0.1',
      url: 'http://127.0.0.1:4173', reuseExistingServer: false, timeout: 180_000,
    },
    {
      command: 'npx vite preview --mode e2e-noconfig --outDir dist-e2e-noconfig --port 4174 --strictPort --host 127.0.0.1',
      url: 'http://127.0.0.1:4174', reuseExistingServer: false, timeout: 180_000,
    },
    {
      command: 'npx vite preview --mode e2e-shop --outDir dist-e2e-shop --port 4175 --strictPort --host 127.0.0.1',
      url: 'http://127.0.0.1:4175', reuseExistingServer: false, timeout: 180_000,
    },
  ],
});
