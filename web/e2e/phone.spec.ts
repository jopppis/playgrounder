// The layout on a phone: the search field on the map, and one sheet at the bottom that holds
// home, a page, the search results or a playground.

import type { Page } from '@playwright/test';
import {
  details,
  expect,
  home,
  markVisited,
  openPage,
  searchField,
  sidebar,
  storedSetting,
  test,
  visitedButton,
} from './fixtures.ts';

/** How much of the screen the sheet covers. */
function sheetHeight(page: Page): Promise<number> {
  return page.locator('.snap-scroller').evaluate((el) => Math.min(el.scrollTop, el.clientHeight));
}

test('Sulje closes the sheet, and ☰ in the search field opens it again', async ({ page }) => {
  await page.goto('/#12/60.25/24.95');
  await expect(home(page)).toBeVisible();
  await expect.poll(() => sheetHeight(page)).toBeGreaterThan(100);

  await sidebar(page).getByRole('button', { name: 'Sulje' }).tap();
  const open = page.getByRole('button', { name: 'Haku, suodattimet ja tilastot' });
  await expect(open).toBeVisible();
  await expect(open).toBeFocused();
  await expect.poll(() => sheetHeight(page)).toBe(0);
  await expect.poll(() => storedSetting(page, 'sidebarOpen')).toBe(false);

  await open.tap();
  await expect(home(page)).toBeVisible();
  await expect.poll(() => sheetHeight(page)).toBeGreaterThan(100);
  await expect(open).toBeHidden();
});

test('a sheet that typing opened closes again once the search is cleared', async ({ page }) => {
  await page.goto('/#12/60.25/24.95');
  await sidebar(page).getByRole('button', { name: 'Sulje' }).tap();
  await expect.poll(() => sheetHeight(page)).toBe(0);

  await searchField(page).fill('silta');
  await expect(sidebar(page).getByRole('region', { name: 'Hae leikkipaikkaa' })).toBeVisible();
  await page.getByRole('button', { name: 'Tyhjennä haku' }).tap();
  await expect(page.getByRole('button', { name: 'Haku, suodattimet ja tilastot' })).toBeVisible();
  await expect.poll(() => sheetHeight(page)).toBe(0);
  // It stays closed at the next start.
  expect(await storedSetting(page, 'sidebarOpen')).toBe(false);
});

test('dragging the sheet down closes it', async ({ page }) => {
  await page.goto('/#12/60.25/24.95');
  await expect(home(page)).toBeVisible();
  await expect.poll(() => sheetHeight(page)).toBeGreaterThan(100);
  // As a drag does: the browser scrolls the sheet down.
  await page.locator('.snap-scroller').evaluate((el) => el.scrollTo({ top: 0 }));
  await expect(page.getByRole('button', { name: 'Haku, suodattimet ja tilastot' })).toBeVisible();
});

test('a page opens in the sheet, and Back returns home', async ({ page }) => {
  await page.goto('/#12/60.25/24.95');
  const filters = await openPage(page, 'Suodattimet');
  await expect(filters.getByText('Kartalla 3 leikkipaikkaa')).toBeVisible();
  await sidebar(page).getByRole('button', { name: 'Takaisin' }).tap();
  await expect(home(page)).toBeVisible();
  await expect(filters).toBeHidden();
});

test('a playground opens in the sheet, and Sulje returns home', async ({ page }) => {
  await page.goto('/#p=2');
  const panel = details(page);
  await expect(panel.getByRole('heading', { name: 'Leikkipuisto Soihtu' })).toBeVisible();
  await markVisited(panel);
  await expect(visitedButton(panel)).toBeVisible();
  // The map counts its centre above the sheet.
  const padding = () =>
    page.evaluate(() => document.documentElement.style.getPropertyValue('--map-pad-bottom'));
  await expect.poll(async () => Number.parseInt(await padding(), 10)).toBeGreaterThan(100);

  await panel.getByRole('button', { name: 'Sulje' }).tap();
  await expect(home(page)).toBeVisible();
});

test('search results open a playground in the sheet', async ({ page }) => {
  await page.goto('/#12/60.25/24.95');
  await searchField(page).fill('silta');
  await sidebar(page)
    .getByRole('button', { name: /^Leikkipaikka Siltalanpuisto/ })
    .tap();
  await expect(
    details(page).getByRole('heading', { name: 'Leikkipaikka Siltalanpuisto' }),
  ).toBeVisible();
});
