import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests/browser',
  testMatch: '**/*.pw.ts',
  workers: 1,
  timeout: 45000,
  webServer: {
    command: 'npm.cmd start',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: true,
    timeout: 30000,
  },
  use: {
    baseURL: 'http://127.0.0.1:5173',
    channel: 'chrome',
    viewport: { width: 1400, height: 1000 },
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
  },
})
