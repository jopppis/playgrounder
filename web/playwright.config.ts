import { defineConfig, devices } from '@playwright/test';

const port = 4173;

// Runs against the production build (`npm run build` first), served by `vite preview`.
export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'retain-on-failure',
    // The app starts in the browser's language. The tests read the Finnish strings.
    locale: 'fi-FI',
    // Routes don't see what a service worker fetches, so the tests that serve their own data
    // block it. offline.spec.ts allows it.
    serviceWorkers: 'block',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: 'phone.spec.ts' },
    // The layout on a phone: the search field on the map and the bottom sheet.
    {
      name: 'phone',
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, hasTouch: true },
      testMatch: ['phone.spec.ts', 'offline.spec.ts'],
    },
  ],
  webServer: {
    command: `npm run preview -- --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
  },
});
