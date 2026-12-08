import { expect, test } from '@playwright/test';

test('app starts', async ({ page }) => {
  // No base map: the style is a plain background, so the test needs no network.
  await page.route('/data/manifest.json', (route) => route.fulfill({ json: { format: 1 } }));
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Leikkipuistokartta' })).toBeAttached();
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
  expect(errors).toEqual([]);
});
