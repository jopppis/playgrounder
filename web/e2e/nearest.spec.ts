import type { Page } from '@playwright/test';
import { details, expect, goHome, openPage, sidebar, test } from './fixtures.ts';

test('the list starts from the playground nearest to the map’s centre', async ({ page }) => {
  // The map's centre is at Tähtimöpuisto, in Espoo.
  await page.goto('/#14/60.23195/24.778303');
  const list = await openPage(page, 'Lähimmät leikkipaikat');
  const rows = list.getByRole('listitem');
  await expect(rows).toHaveText([
    'Tähtimöpuiston leikkipaikkaEspoo · 0 m',
    'Leikkipuisto SoihtuHelsinki · 8,8 km',
    'Leikkipaikka SiltalanpuistoHelsinki · 12 km',
  ]);
  // Everything fits on one page.
  await expect(list.getByRole('button', { name: 'Seuraavat' })).toBeHidden();

  // The list has only the playgrounds the filters show. None of the three is visited.
  await goHome(page);
  const filters = sidebar(page).getByRole('region', { name: 'Suodattimet' });
  await filters.getByText('Vieraillut', { exact: true }).click();
  await openPage(page, 'Lähimmät leikkipaikat');
  await expect(list.getByText('Suodattimet piilottavat kaikki leikkipaikat.')).toBeVisible();
  await goHome(page);
  await filters.getByRole('button', { name: 'Poista suodattimet' }).click();

  // Choosing a playground opens it, and the list then starts from it.
  await openPage(page, 'Lähimmät leikkipaikat');
  await rows.getByRole('button', { name: /^Leikkipuisto Soihtu/ }).click();
  await expect(details(page).getByRole('heading', { name: 'Leikkipuisto Soihtu' })).toBeVisible();
  await details(page).getByRole('button', { name: 'Sulje' }).click();
  await expect(rows.first()).toHaveText('Leikkipuisto SoihtuHelsinki · 0 m');
});

/** 45 playgrounds, one a kilometre further north than the one before. */
async function routeRow(page: Page) {
  await page.route('/data/playgrounds.test.json', (route) =>
    route.fulfill({
      json: {
        type: 'FeatureCollection',
        features: Array.from({ length: 45 }, (_, i) => ({
          type: 'Feature',
          id: i + 1,
          geometry: { type: 'Point', coordinates: [24.94, 60.17 + i / 111.195] },
          properties: { name: `Leikkipaikka ${i + 1}`, municipality: '091', source: 'osm', rev: 1 },
        })),
        municipalities: {
          '091': { fi: 'Helsinki', sv: 'Helsingfors', bbox: [24.83, 60.1, 25.25, 60.6] },
        },
      },
    }),
  );
}

test('the list goes a page at a time', async ({ page }) => {
  await routeRow(page);
  await page.goto('/#14/60.17/24.94');
  const list = await openPage(page, 'Lähimmät leikkipaikat');
  const rows = list.getByRole('listitem');
  const previous = list.getByRole('button', { name: 'Edelliset' });
  const next = list.getByRole('button', { name: 'Seuraavat' });
  await expect(list.getByRole('status')).toHaveText('1–20 / 45');
  await expect(rows).toHaveCount(20);
  await expect(rows.first()).toHaveText('Leikkipaikka 1Helsinki · 0 m');
  await expect(previous).toBeDisabled();

  await next.click();
  await expect(list.getByRole('status')).toHaveText('21–40 / 45');
  await expect(rows.first()).toHaveText('Leikkipaikka 21Helsinki · 20 km');
  // The focus goes to the page's first playground.
  await expect(rows.first().getByRole('button')).toBeFocused();

  await next.click();
  await expect(list.getByRole('status')).toHaveText('41–45 / 45');
  await expect(rows).toHaveCount(5);
  await expect(next).toBeDisabled();
  await expect(rows.first().getByRole('button')).toBeFocused();

  await previous.click();
  await expect(list.getByRole('status')).toHaveText('21–40 / 45');
});

test('the list keeps its page while the map follows the user’s location', async ({
  page,
  context,
}) => {
  await routeRow(page);
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 60.17, longitude: 24.94 });
  await page.goto('/#14/60.17/24.94');
  const list = await openPage(page, 'Lähimmät leikkipaikat');
  const status = list.getByRole('status');
  // The map follows the location from here on.
  await page.getByRole('button', { name: 'Näytä sijaintini' }).click();
  await expect(page).toHaveURL(/#14\/60\.17\/24\.94$/);
  await list.getByRole('button', { name: 'Seuraavat' }).click();
  await expect(status).toHaveText('21–40 / 45');

  // A new position 300 m north moves the map, and the list stays on its page.
  await context.setGeolocation({ latitude: 60.1727, longitude: 24.94 });
  await expect(page).toHaveURL(/60\.172/);
  await expect(status).toHaveText('21–40 / 45');

  // A move of kilometres starts the list from its first page.
  await context.setGeolocation({ latitude: 60.2, longitude: 24.94 });
  await expect(status).toHaveText('1–20 / 45');
});
