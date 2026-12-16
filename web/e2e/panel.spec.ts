// The panel on a wide screen: over the map at its top left, compact on home, and full height
// with a page or a playground.

import { details, expect, home, searchField, sidebar, storedSetting, test } from './fixtures.ts';

test('the chevron collapses the panel to the search field, and ☰ opens it again', async ({
  page,
}) => {
  await page.goto('/');
  await expect(home(page)).toBeVisible();
  await page.getByRole('button', { name: 'Pienennä paneeli' }).click();
  await expect(sidebar(page)).toBeHidden();
  await expect(searchField(page)).toBeVisible();
  const open = page.getByRole('button', { name: 'Haku, suodattimet ja tilastot' });
  await expect(open).toBeFocused();
  await expect(open).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(() => storedSetting(page, 'sidebarOpen')).toBe(false);

  // The next start keeps it collapsed.
  await page.goto('/#12/60.2/24.9');
  await page.reload();
  await expect(searchField(page)).toBeVisible();
  await expect(sidebar(page)).toBeHidden();

  await open.click();
  await expect(home(page)).toBeVisible();
  await expect.poll(() => storedSetting(page, 'sidebarOpen')).toBe(true);
});

test('a playground grows the panel, and the map counts its centre beside it', async ({ page }) => {
  await page.goto('/#p=2');
  const panel = details(page);
  await expect(panel.getByRole('heading', { name: 'Leikkipuisto Soihtu' })).toBeVisible();
  // The search field stays at the top, without the chevron.
  await expect(searchField(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pienennä paneeli' })).toBeHidden();
  const width = await page.locator('.wide-panel').evaluate((el) => el.getBoundingClientRect());
  expect(width.height).toBe(page.viewportSize()?.height);
  const padding = () =>
    page.evaluate(() => document.documentElement.style.getPropertyValue('--map-pad-left'));
  await expect.poll(padding).toBe(`${width.width}px`);

  // Sulje returns to home, which needs no padding.
  await panel.getByRole('button', { name: 'Sulje' }).click();
  await expect(home(page)).toBeVisible();
  await expect.poll(padding).toBe('0px');
});

test('typing in the search field shows the results in place of a playground', async ({ page }) => {
  await page.goto('/#p=2');
  await expect(details(page).getByRole('heading', { name: 'Leikkipuisto Soihtu' })).toBeVisible();
  await searchField(page).fill('silta');
  await expect(details(page)).toBeHidden();
  await sidebar(page)
    .getByRole('button', { name: /^Leikkipaikka Siltalanpuisto/ })
    .click();
  await expect(
    details(page).getByRole('heading', { name: 'Leikkipaikka Siltalanpuisto' }),
  ).toBeVisible();

  // Closed, the playground leaves the results, until Escape clears them.
  await details(page).getByRole('button', { name: 'Sulje' }).click();
  await expect(
    sidebar(page).getByRole('button', { name: /^Leikkipaikka Siltalanpuisto/ }),
  ).toBeVisible();
  await searchField(page).press('Escape');
  await expect(searchField(page)).toHaveValue('');
  await expect(home(page)).toBeVisible();
});

test('a panel that typing opened collapses again once the search is cleared', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Pienennä paneeli' }).click();
  await expect(sidebar(page)).toBeHidden();
  await searchField(page).fill('silta');
  await expect(sidebar(page)).toBeVisible();
  await searchField(page).press('Escape');
  await expect(sidebar(page)).toBeHidden();
  await expect(searchField(page)).toBeFocused();
});
