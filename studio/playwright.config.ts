import { defineConfig } from '@playwright/test';

// Set CHROMIUM_PATH to use a Chromium that is already installed.
const executablePath = process.env['CHROMIUM_PATH'];

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.spec.ts',
  workers: 1,
  timeout: 1_500_000, // the full click-through installs packages and runs migrations
  expect: { timeout: 15_000 },
  use: {
    viewport: { width: 1280, height: 900 },
    launchOptions: executablePath ? { executablePath } : {},
  },
});
