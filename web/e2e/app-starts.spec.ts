import { expect, openPage, openSidebar, sidebar, storedSetting, test } from './fixtures.ts';

test('app starts', async ({ page }) => {
  await page.goto('/');

  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
  // A first visit shows the map, with the sidebar closed.
  await expect(sidebar(page)).toBeHidden();
  await openSidebar(page);
  await expect(page.getByRole('heading', { name: 'Leikkipuistokartta' })).toBeVisible();
  await expect(sidebar(page).getByText('Koko Suomi')).toBeVisible();
  await expect(sidebar(page).getByText('0 / 3')).toBeVisible();
});

test('the legend explains the symbols on the map', async ({ page }) => {
  await page.goto('/');
  const legend = await openPage(page, 'Karttamerkit');
  await expect(legend.getByRole('listitem')).toHaveCount(5);
  await expect(legend.getByText('5 leikkipaikkaa, osa vierailtuja')).toBeVisible();
});

test('a reload keeps the sidebar page, and Back returns home without moving the map', async ({
  page,
}) => {
  await page.goto('/#12/60.2/24.9');
  const filters = await openPage(page, 'Suodattimet');
  await expect(filters.getByText('Kartalla 3 leikkipaikkaa')).toBeVisible();

  await page.reload();
  await expect(filters.getByText('Kartalla 3 leikkipaikkaa')).toBeVisible();

  await page.goBack();
  await expect(sidebar(page).getByText('Koko Suomi')).toBeVisible();
  await expect(filters).toBeHidden();
  await expect(page).toHaveURL(/#12\/60\.2\/24\.9$/);
  // Left open beside the map, the sidebar opens at the next start too.
  await expect.poll(() => storedSetting(page, 'sidebarOpen')).toBe(true);
});

test('the language changes and stays', async ({ page }) => {
  await page.goto('/');
  await openSidebar(page);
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
