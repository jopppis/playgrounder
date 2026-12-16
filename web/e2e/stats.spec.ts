import { details, expect, goHome, markVisited, openPage, sidebar, test } from './fixtures.ts';

test('the progress counts the playgrounds on the map, and the statistics can', async ({ page }) => {
  // Siltalanpuisto, in Helsinki, is visited.
  await page.goto('/#p=3');
  const panel = details(page);
  await markVisited(panel);
  await panel.getByRole('button', { name: 'Sulje' }).click();

  // Showing only unvisited playgrounds leaves two of the three on the map.
  const filters = await openPage(page, 'Suodattimet');
  await filters.getByText('Vierailemattomat', { exact: true }).click();
  await expect(filters.getByText('Kartalla 2 / 3 leikkipaikkaa')).toBeVisible();

  // The home page counts the one of them in Helsinki, at the map's centre.
  await goHome(page);
  const visited = sidebar(page).getByRole('region', { name: 'Vieraillut leikkipaikat' });
  await expect(visited.getByText('Vain suodattimien mukaiset leikkipaikat.')).toBeVisible();
  await expect(visited).toContainText('Helsinki');
  await expect(visited).toContainText('Vierailtu 0 / 1');
  // Suodattimet's badge counts the filters that are on, and its name says so.
  await expect(
    sidebar(page).getByRole('button', { name: 'Suodattimet, 1 käytössä' }),
  ).toBeVisible();

  // The statistics count all three, in Finland too, until the user applies the filters.
  const stats = await openPage(page, 'Tilastot');
  const finland = stats.getByRole('listitem').filter({ hasText: 'Koko Suomi' });
  await expect(finland).toContainText('1 / 3');
  await expect(stats.getByRole('region', { name: 'Kunnittain' })).toContainText('1 / 2');
  await stats.getByRole('checkbox', { name: 'Käytä suodattimia' }).check();
  await expect(finland).toContainText('0 / 2');
  await expect(stats.getByRole('region', { name: 'Kunnittain' })).toBeHidden();
  await expect(stats.getByRole('region', { name: 'Vuosittain' })).toBeHidden();
});
