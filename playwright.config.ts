import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 45_000,
  workers: 2,
  fullyParallel: true,
  reporter: [['list']],
  webServer: { command: 'node scripts/serve-demo.mjs', url: 'http://127.0.0.1:4173/', reuseExistingServer: true },
});
