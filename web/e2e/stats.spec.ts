import { details, expect, goHome, openPage, sidebar, test } from './fixtures.ts';

test('the progress counts the playgrounds on the map, and the statistics can', async ({ page }) => {
  // Siltalanpuisto, in Helsinki, is visited.
  await page.goto('/#p=3');
  const panel = details(page);
  await panel.getByRole('checkbox', { name: 'Vierailtu' }).check();
  await panel.getByRole('button', { name: 'Sulje' }).click();

  const finland = (region: ReturnType<typeof sidebar>) =>
    region.getByRole('listitem').filter({ hasText: 'Koko Suomi' });

  // Showing only unvisited playgrounds leaves two of the three on the map.
  const filters = await openPage(page, 'Suodattimet');
  await filters.getByText('Vierailemattomat', { exact: true }).click();
  await expect(filters.getByText('Kartalla 2 / 3 leikkipaikkaa')).toBeVisible();

  // The home page counts those two.
  await goHome(page);
  const side = sidebar(page);
  await expect(side.getByText('Vain suodattimien mukaiset leikkipaikat.')).toBeVisible();
  await expect(finland(side)).toContainText('0 / 2');

  // The statistics count all three until the user applies the filters.
  const stats = await openPage(page, 'Tilastot');
  await expect(finland(stats)).toContainText('1 / 3');
  await expect(stats.getByRole('region', { name: 'Kunnittain' })).toContainText('1 / 2');
  await stats
    .getByRole('checkbox', { name: 'Laske vain suodattimien mukaiset leikkipaikat' })
    .check();
  await expect(finland(stats)).toContainText('0 / 2');
  await expect(stats.getByRole('region', { name: 'Kunnittain' })).toBeHidden();
  await expect(stats.getByRole('region', { name: 'Vuosittain' })).toBeHidden();
});
