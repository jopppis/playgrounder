import { expect, test } from '@playwright/test';

test('app starts', async ({ page }) => {
  // No base map: the style is a plain background, so the test needs no network.
  await page.route('/data/manifest.json', (route) =>
    route.fulfill({
      json: {
        format: 1,
        playgrounds: { url: '/data/playgrounds.test.json', count: 3, updatedAt: '2026-01-01' },
      },
    }),
  );
  await page.route('/data/playgrounds.test.json', (route) =>
    route.fulfill({ path: 'e2e/fixtures/playgrounds.json' }),
  );
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // MapLibre reports a broken style or layer as a console error.
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Leikkipuistokartta' })).toBeVisible();
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
  await expect(page.getByText('3 leikkipaikkaa')).toBeVisible();
  expect(errors).toEqual([]);
});
