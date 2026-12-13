import { expect, goHome, openPage, openSidebar, sidebar, storedSetting, test } from './fixtures.ts';

test('app starts', async ({ page }) => {
  await page.goto('/');

  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
  // A first visit shows the map, with the sidebar closed.
  await expect(sidebar(page)).toBeHidden();
  await openSidebar(page);
  await expect(page.getByRole('heading', { name: 'Leikkipuistokartta' })).toBeVisible();
  await expect(sidebar(page).getByRole('searchbox', { name: 'Hae leikkipaikkaa' })).toBeVisible();
  // All of Finland has no progress. Only a municipality the map is zoomed in on has.
  await expect(sidebar(page).getByRole('region', { name: 'Vieraillut leikkipaikat' })).toBeHidden();
});

test('the about page links to the legend, which explains the symbols on the map', async ({
  page,
}) => {
  await page.goto('/');
  const about = await openPage(page, 'Tietoa Leikkipuistokartasta');
  const link = about.getByRole('button', { name: 'Karttamerkit' });
  await link.click();
  const legend = sidebar(page).getByRole('region', { name: 'Karttamerkit' });
  await expect(legend.getByRole('listitem')).toHaveCount(5);
  await expect(legend.getByText('5 leikkipaikkaa, osa vierailtuja')).toBeVisible();

  // Back returns to the about page, at the legend's row.
  await goHome(page);
  await expect(link).toBeFocused();
  await goHome(page);
  await expect(sidebar(page).getByRole('searchbox', { name: 'Hae leikkipaikkaa' })).toBeVisible();
});

test('the home page has the main filters, and clears them', async ({ page }) => {
  await page.goto('/');
  await openSidebar(page);
  const home = sidebar(page).getByRole('region', { name: 'Suodattimet' });
  const clear = home.getByRole('button', { name: 'Poista suodattimet' });
  const allFilters = sidebar(page).getByRole('button', { name: /^Kaikki suodattimet/ });
  await expect(clear).toBeDisabled();

  // None of the three is visited.
  await home.getByText('Vieraillut', { exact: true }).click();
  await home.getByRole('checkbox', { name: 'Piilota nimettömät' }).check();
  await expect(allFilters).toContainText('Näkyvissä 0 / 3');
  await expect
    .poll(() => storedSetting(page, 'filters'))
    .toEqual({ visited: true, hideUnnamed: true });

  // The page of all filters has the same ones.
  const filters = await openPage(page, 'Kaikki suodattimet');
  await expect(filters.getByRole('radio', { name: 'Vieraillut' })).toBeChecked();
  await expect(filters.getByRole('checkbox', { name: 'Piilota nimettömät' })).toBeChecked();
  await goHome(page);

  await clear.click();
  await expect(clear).toBeDisabled();
  await expect(home.getByRole('radio', { name: 'Kaikki' })).toBeChecked();
  await expect(allFilters).not.toContainText('Näkyvissä');
  await expect.poll(() => storedSetting(page, 'filters')).toEqual({});
});

test('the about page links to the source code, its version and the contact address', async ({
  page,
}) => {
  await page.goto('/');
  const about = await openPage(page, 'Tietoa Leikkipuistokartasta');
  await expect(about.getByRole('link', { name: 'Lähdekoodi GitHubissa' })).toHaveAttribute(
    'href',
    'https://github.com/jopppis/playgrounder',
  );
  // The build's version and commit, as the build wrote them into index.html. A build with
  // changes under Unreleased in CHANGELOG.md, such as a pull request's, is `unreleased`.
  const build = (await page.locator('meta[name="build"]').getAttribute('content')) ?? '';
  expect(build).toMatch(/^(unreleased|\d+(\.\d+)+) [0-9a-f]{40}$/);
  const [version = '', commit = ''] = build.split(' ');
  if (version === 'unreleased') {
    await expect(about.getByText('Julkaisematon versio,')).toBeVisible();
    await expect(about.getByRole('link', { name: /^\d+(\.\d+)+$/ })).toHaveCount(0);
  } else {
    await expect(about.getByText(`Versio ${version},`)).toBeVisible();
    await expect(about.getByRole('link', { name: version, exact: true })).toHaveAttribute(
      'href',
      `https://github.com/jopppis/playgrounder/releases/tag/v${version}`,
    );
  }
  await expect(about.getByRole('link', { name: commit.slice(0, 7) })).toHaveAttribute(
    'href',
    `https://github.com/jopppis/playgrounder/commit/${commit}`,
  );
  await expect(about.getByRole('link', { name: 'leikkipuistokartta@vjoe.fi' })).toHaveAttribute(
    'href',
    'mailto:leikkipuistokartta@vjoe.fi',
  );
});

test('the about page links to the sources and licences of the data and the libraries', async ({
  page,
}) => {
  await page.goto('/');
  const about = await openPage(page, 'Tietoa Leikkipuistokartasta');
  const link = about.getByRole('button', { name: 'Lähteet ja lisenssit' });
  await link.click();
  const licences = sidebar(page).getByRole('region', { name: 'Lähteet ja lisenssit' });
  await expect(licences.getByText('Tampere: Tampereen kaupunki')).toBeVisible();
  await expect(licences.getByRole('link', { name: 'ODbL 1.0' }).first()).toHaveAttribute(
    'href',
    'https://opendatacommons.org/licenses/odbl/1-0/',
  );
  await expect(licences.getByText('MapLibre GL JS, BSD-3-Clause')).toBeVisible();

  // Back returns to the about page, at the row of the sources and licences.
  await goHome(page);
  await expect(link).toBeFocused();
  await expect(about.getByText('Tampere: Tampereen kaupunki')).toBeHidden();
});

test('a reload keeps the sidebar page, and Back returns home without moving the map', async ({
  page,
}) => {
  await page.goto('/#12/60.2/24.9');
  const filters = await openPage(page, 'Kaikki suodattimet');
  await expect(filters.getByText('Kartalla 3 leikkipaikkaa')).toBeVisible();

  await page.reload();
  await expect(filters.getByText('Kartalla 3 leikkipaikkaa')).toBeVisible();

  await page.goBack();
  await expect(sidebar(page).getByRole('searchbox', { name: 'Hae leikkipaikkaa' })).toBeVisible();
  await expect(filters).toBeHidden();
  await expect(page).toHaveURL(/#12\/60\.2\/24\.9$/);
  // Left open beside the map, the sidebar opens at the next start too.
  await expect.poll(() => storedSetting(page, 'sidebarOpen')).toBe(true);
});

test('Escape goes back home from a page, and then closes the sidebar', async ({ page }) => {
  await page.goto('/#12/60.2/24.9');
  const filters = await openPage(page, 'Kaikki suodattimet');
  // The sidebar hears Escape once the focus has moved from the removed row to the page.
  await expect(sidebar(page).getByRole('heading', { name: 'Kaikki suodattimet' })).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(filters).toBeHidden();
  await expect(sidebar(page).getByRole('searchbox', { name: 'Hae leikkipaikkaa' })).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(sidebar(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Haku, suodattimet ja tilastot' })).toBeFocused();
  await expect.poll(() => storedSetting(page, 'sidebarOpen')).toBe(false);
});

test('Back returns home from a page opened after the user entered a new URL', async ({ page }) => {
  await page.goto('/#12/60.2/24.9');
  await openSidebar(page);
  // As if typed in the address bar: a new history entry the app didn't make.
  await page.evaluate(() => {
    location.hash = '13/60.2/24.9';
  });
  const filters = await openPage(page, 'Kaikki suodattimet');
  await goHome(page);
  await expect(sidebar(page).getByRole('searchbox', { name: 'Hae leikkipaikkaa' })).toBeVisible();
  await expect(filters).toBeHidden();
});

test('the language changes and stays', async ({ page }) => {
  await page.goto('/');
  await openSidebar(page);
  await sidebar(page).getByRole('button', { name: 'In English' }).click();

  const english = page.getByRole('complementary', { name: 'Search, filters and statistics' });
  await expect(english.getByRole('searchbox', { name: 'Search for a playground' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  // The new map's controls are in English too.
  await expect(page.getByRole('button', { name: 'Zoom in' })).toBeVisible();
  await expect.poll(() => storedSetting(page, 'language')).toBe('en');

  await page.reload();
  await expect(english.getByRole('searchbox', { name: 'Search for a playground' })).toBeVisible();
  await english.getByRole('button', { name: 'Suomeksi' }).click();
  await expect(sidebar(page).getByRole('searchbox', { name: 'Hae leikkipaikkaa' })).toBeVisible();
});
