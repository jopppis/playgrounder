import { expect, sidebar, storedSetting, test } from './fixtures.ts';

test('app starts', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Leikkipuistokartta' })).toBeVisible();
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
  await expect(sidebar(page).getByText('Koko Suomi')).toBeVisible();
  await expect(sidebar(page).getByText('0 / 3')).toBeVisible();
});

test('the language changes and stays', async ({ page }) => {
  await page.goto('/');
  await sidebar(page).getByRole('button', { name: 'In English' }).click();

  const english = page.getByRole('complementary', { name: 'Search, filters and statistics' });
  await expect(english.getByText('All of Finland')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  // The new map's controls are in English too.
  await expect(page.getByRole('button', { name: 'Zoom in' })).toBeVisible();
  await expect.poll(() => storedSetting(page, 'language')).toBe('en');

  await page.reload();
  await expect(english.getByText('All of Finland')).toBeVisible();
  await english.getByRole('button', { name: 'Suomeksi' }).click();
  await expect(sidebar(page).getByText('Koko Suomi')).toBeVisible();
});
