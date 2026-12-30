// Automated UI tests (Playwright, Chromium). They start their own API + UI on separate ports against the
// TEST database, so they never touch the demo data in the main database. Run: npm run test:ui
import { defineConfig, devices } from '@playwright/test'
import { existsSync } from 'node:fs'

if (existsSync('.env')) process.loadEnvFile('.env')
const testDb = process.env.TEST_DATABASE_URL ?? ''
if (!/^postgres(ql)?:\/\//.test(testDb)) throw new Error('TEST_DATABASE_URL is not set to a PostgreSQL database (see .env.example).')
if (testDb === process.env.DATABASE_URL) throw new Error('TEST_DATABASE_URL must point to a separate database: the UI tests wipe it.')
const API_PORT = process.env.UI_TEST_API_PORT ?? '4100'
const UI_PORT = process.env.UI_TEST_UI_PORT ?? '5273'
const VISION_MOCK_PORT = process.env.VISION_MOCK_PORT ?? '5156'
const serverEnv: Record<string, string> = {
  ...(process.env as Record<string, string>),
  PORT: API_PORT,
  DATABASE_URL: testDb,
  AI_AGENT_DISABLED: '1', // UI tests never call a real LLM
  ALLOW_X_USER: '1', // API set-up calls name the user in an X-User header; the pages themselves sign in
  VISION_URL: `http://127.0.0.1:${VISION_MOCK_PORT}/`, VISION_MOCK_PORT, // identity checks use a mock comparison service
  SMTP_USER: '', SMTP_PASS: '', // ...and never send real email, even when .env has mail settings
}

export default defineConfig({
  testDir: './e2e-ui',
  // The tests share one database and replay business flows, so they run one at a time, in file order.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }], ['json', { outputFile: 'test-results/ui-results.json' }]],
  use: {
    baseURL: `http://localhost:${UI_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    viewport: { width: 1440, height: 900 },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  webServer: [
    { command: 'node e2e-ui/vision-mock.mjs', url: `http://127.0.0.1:${VISION_MOCK_PORT}/health`, env: serverEnv, reuseExistingServer: false },
    { command: 'npm run start -w server', url: `http://localhost:${API_PORT}/api/health`, env: serverEnv, reuseExistingServer: false, timeout: 180_000, stdout: 'ignore', stderr: 'pipe' },
    { command: 'npm run dev -w client', url: `http://localhost:${UI_PORT}`, env: { ...serverEnv, API_PORT, UI_PORT }, reuseExistingServer: false, timeout: 120_000, stdout: 'ignore', stderr: 'pipe' },
  ],
})
