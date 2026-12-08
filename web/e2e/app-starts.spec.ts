import { expect, test } from './fixtures.ts';

test('app starts', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Leikkipuistokartta' })).toBeVisible();
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
  await expect(page.getByText('3 leikkipaikkaa')).toBeVisible();
});
