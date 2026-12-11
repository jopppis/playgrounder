// The service worker keeps the app and its data, so the app opens offline after one visit.

import type { BrowserContext } from '@playwright/test';
import { expect, openSidebar, sidebar, test } from './fixtures.ts';

test.use({ serviceWorkers: 'allow' });

test('app opens offline', async ({ page, context }) => {
  await serveData(context);
  // Helsinki, where two of the playgrounds are.
  await page.goto('/#12/60.2/24.9');
  await openSidebar(page);
  await expect(sidebar(page).getByText('0 / 2')).toBeVisible();
  // The service worker has stored the app and controls the page.
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  await context.setOffline(true);
  const response = await page.reload();
  expect(response?.fromServiceWorker()).toBe(true);
  await expect(sidebar(page).getByText('0 / 2')).toBeVisible();
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
});

/** The test data for the service worker's own requests, which the page's routes don't see. */
async function serveData(context: BrowserContext) {
  await context.route('/data/manifest.json', (route) =>
    route.fulfill({
      json: {
        format: 1,
        playgrounds: { url: '/data/playgrounds.test.json', count: 3, updatedAt: '2026-01-01' },
      },
    }),
  );
  await context.route('/data/playgrounds.test.json', (route) =>
    route.fulfill({ path: 'e2e/fixtures/playgrounds.json' }),
  );
}
