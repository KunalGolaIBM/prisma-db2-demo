import { defineConfig } from '@playwright/test';

// Set CHROMIUM_PATH to use a Chromium that is already installed.
const executablePath = process.env['CHROMIUM_PATH'];

export default defineConfig({
  testDir: 'test',
  testMatch: '*.e2e.spec.ts',
  workers: 1,
  timeout: 120_000,
  use: { launchOptions: executablePath ? { executablePath } : {} },
});
