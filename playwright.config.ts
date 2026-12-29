import { defineConfig, devices } from '@playwright/test'

const port = Number(process.env.HARF_PORT || 4173)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid HARF_PORT')
const baseURL = 'http://127.0.0.1:' + port

export default defineConfig({
  testDir: './e2e',
  outputDir: 'test-results/' + port,
  workers: 2,
  retries: 0,
  forbidOnly: true,
  use: { baseURL, locale: 'en-US', screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
  ],
  webServer: {
    command: 'npm run preview -- --port ' + port + ' --strictPort',
    url: baseURL,
    reuseExistingServer: false,
  },
})
