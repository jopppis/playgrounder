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

/** Whether the sheet has settled: the clip is back once it stops. */
function settled(page: Page): Promise<boolean> {
  return page
    .locator('.snap-scroller')
    .evaluate((el) => el.scrollTop > 0 && (el as HTMLElement).style.clipPath !== 'none');
}

/** Whether the sheet has settled at its low height. */
function settledLow(page: Page): Promise<boolean> {
  return page
    .locator('.snap-scroller')
    .evaluate(
      (el) =>
        el.scrollTop > 0 &&
        el.scrollTop === (el.querySelector('.snap-low') as HTMLElement).offsetTop &&
        (el as HTMLElement).style.clipPath !== 'none',
    );
}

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

test('dragging shut a playground being added asks first, and keeping it raises the sheet', async ({
  page,
}) => {
  await page.goto('/#17/60.23195/24.778303');
  const changes = await openPage(page, 'Muutoksesi karttaan');
  await changes.getByRole('button', { name: 'Lisää leikkipaikka' }).tap();
  const heading = details(page).getByRole('heading', { name: 'Uusi leikkipaikka' });
  await expect(heading).toBeVisible();
  // A drag while the sheet still moves to the form would be overridden by the move.
  await expect.poll(() => settledLow(page)).toBe(true);

  const dialog = page.getByRole('dialog', { name: 'Hylätäänkö muutokset?' });
  await page.locator('.snap-scroller').evaluate((el) => el.scrollTo({ top: 0 }));
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Peruuta' }).tap();
  await expect(heading).toBeVisible();
  await expect.poll(() => settledLow(page)).toBe(true);

  await page.locator('.snap-scroller').evaluate((el) => el.scrollTo({ top: 0 }));
  await dialog.getByRole('button', { name: 'Hylkää' }).tap();
  await expect(heading).toBeHidden();
  await expect.poll(() => sheetHeight(page)).toBe(0);
});

test('dragging home higher opens the list of pages', async ({ page }) => {
  await page.goto('/#12/60.25/24.95');
  await expect(home(page)).toBeVisible();
  const menu = sidebar(page).getByRole('button', { name: 'Valikko' });
  await expect(menu).toBeVisible();
  // Home rests at its own height, below the low mark.
  await expect.poll(() => settled(page)).toBe(true);
  const rest = await sheetHeight(page);
  expect(rest).toBeGreaterThan(100);

  // As a drag does: the browser scrolls the sheet up, past home's own height.
  await page.locator('.snap-scroller').evaluate((el, top) => el.scrollTo({ top }), rest + 150);
  await expect(
    sidebar(page).getByRole('button', { name: 'Tietoa Leikkipuistokartasta' }),
  ).toBeVisible();
  await expect(menu).toBeHidden();
  await expect.poll(() => sheetHeight(page)).toBeGreaterThan(rest);
});

test('a mouse drags the sheet: higher opens the list of pages, down closes it', async ({
  page,
}) => {
  await page.goto('/#12/60.25/24.95');
  await expect(home(page)).toBeVisible();
  await expect.poll(() => settled(page)).toBe(true);
  const rest = await sheetHeight(page);
  const handle = await page.locator('.sheet-handle').boundingBox();
  if (!handle) throw new Error('no handle');
  const x = handle.x + handle.width / 2;
  const y = handle.y + handle.height / 2;

  // A short drag goes back to where it rests.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 50, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => settled(page)).toBe(true);
  expect(await sheetHeight(page)).toBe(rest);
  await expect(sidebar(page).getByRole('button', { name: 'Valikko' })).toBeVisible();

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 100, { steps: 5 });
  await page.mouse.move(x, y - 200, { steps: 5 });
  await page.mouse.up();
  await expect(
    sidebar(page).getByRole('button', { name: 'Tietoa Leikkipuistokartasta' }),
  ).toBeVisible();
  await expect.poll(() => sheetHeight(page)).toBeGreaterThan(rest);
  await expect.poll(() => settled(page)).toBe(true);

  const top = await page.locator('.sheet-handle').boundingBox();
  if (!top) throw new Error('no handle');
  await page.mouse.move(x, top.y + 5);
  await page.mouse.down();
  await page.mouse.move(x, top.y + 300, { steps: 5 });
  await page.mouse.move(x, 840, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Haku, suodattimet ja tilastot' })).toBeVisible();
  await expect.poll(() => sheetHeight(page)).toBe(0);
});

test('a mouse click on the sheet still clicks', async ({ page }) => {
  await page.goto('/#12/60.25/24.95');
  await expect.poll(() => settled(page)).toBe(true);
  await sidebar(page).getByRole('button', { name: 'Suodattimet' }).click();
  await expect(sidebar(page).getByText('Kartalla 3 leikkipaikkaa')).toBeVisible();
});
