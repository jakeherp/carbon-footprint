import { defineConfig, devices } from '@playwright/test'

const PORT = 4173
const CI = !!process.env.CI

// Runs against demo mode (DEMO=1): synthetic Octopus/Climatiq/Flighty data served by the dev server,
// so the suite needs no API keys. The local LLM is mocked per test with page.route.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'e2e', use: { ...devices['Desktop Chrome'] }, testIgnore: /readme-screenshot/ },
    // `pnpm screenshot`: regenerates docs/screenshot.png using the real local LLM (OLLAMA_URL)
    {
      name: 'docs',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 }, colorScheme: 'light' },
      testMatch: /readme-screenshot/,
    },
  ],
  webServer: {
    // --bypass-lock: allow this alongside a `pnpm dev` you may already have running
    command: `pnpm exec vite dev --port ${PORT} --strictPort --bypass-lock`,
    url: `http://localhost:${PORT}`,
    env: { DEMO: '1' },
    reuseExistingServer: !CI,
    timeout: 60_000,
  },
})
