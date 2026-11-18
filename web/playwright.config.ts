import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

/**
 * Browser tests run against the production build, served by `vite preview` (twin-app design, Testing Strategy). They are
 * not part of `npm run verify`; run them with `npm run e2e`. The browser is installed once with
 * `npx playwright install chromium`.
 */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${PORT}`, ...devices['Desktop Chrome'] },
  webServer: {
    command: `npx vite build && npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
