import {
  expect,
  goHome,
  home,
  openPage,
  openSidebar,
  searchField,
  sidebar,
  storedSetting,
  test,
} from './fixtures.ts';

test('app starts', async ({ page }) => {
  await page.goto('/');

  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
  // A first visit shows the map, with the search field and the sidebar's home.
  await expect(searchField(page)).toBeVisible();
  await expect(home(page)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Leikkipuistokartta' })).toBeAttached();
  // The panel shows the app's name above the search field.
  await expect(page.locator('.panel-search').getByText('Leikkipuistokartta')).toBeVisible();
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
  await expect(legend.getByRole('listitem')).toHaveCount(6);
  await expect(legend.getByText('5 leikkipaikkaa, osa vierailtuja')).toBeVisible();
  await expect(legend.getByText('Nimetön leikkipaikka')).toBeVisible();

  // Back returns to the about page, at the legend's row.
  await goHome(page);
  await expect(link).toBeFocused();
  await goHome(page);
  await expect(home(page)).toBeVisible();
});

test('Suodattimet is filled while filters are on, and its page clears them', async ({ page }) => {
  await page.goto('/');
  const filters = await openPage(page, 'Suodattimet');
  const clear = filters.getByRole('button', { name: 'Poista suodattimet' });
  await expect(clear).toBeDisabled();

  // None of the three is visited.
  await filters.getByText('Vieraillut', { exact: true }).click();
  await filters
    .getByRole('combobox', { name: 'Nimettömät leikkipaikat' })
    .selectOption('Piilota aina');
  await expect(filters.getByText('Kartalla 0 / 3 leikkipaikkaa')).toBeVisible();
  await expect
    .poll(() => storedSetting(page, 'filters'))
    .toEqual({ visited: true, unnamed: 'none' });
  await goHome(page);
  const shortcut = sidebar(page).getByRole('button', { name: /^Suodattimet/ });
  await expect(shortcut).toHaveAccessibleName('Suodattimet, 2 käytössä');

  await openPage(page, 'Suodattimet');
  await clear.click();
  await expect(clear).toBeDisabled();
  await expect(filters.getByRole('radio', { name: 'Kaikki' })).toBeChecked();
  await expect.poll(() => storedSetting(page, 'filters')).toEqual({});
  await goHome(page);
  await expect(shortcut).toHaveAccessibleName('Suodattimet');

  // Showing every unnamed playground isn't a filter, and clearing the filters keeps it.
  await openPage(page, 'Suodattimet');
  const unnamed = filters.getByRole('combobox', { name: 'Nimettömät leikkipaikat' });
  await unnamed.selectOption('Näytä aina');
  await expect(clear).toBeDisabled();
  await filters.getByText('Vieraillut', { exact: true }).click();
  await clear.click();
  await expect(unnamed).toHaveValue('all');
  await expect.poll(() => storedSetting(page, 'filters')).toEqual({ unnamed: 'all' });
  await goHome(page);
  await expect(shortcut).toHaveAccessibleName('Suodattimet');
});

test('Valikko lists the other pages, and Escape or the map closes the list', async ({ page }) => {
  await page.goto('/');
  await openSidebar(page);
  const menu = sidebar(page).getByRole('button', { name: 'Valikko' });
  const list = sidebar(page).getByRole('navigation', { name: 'Valikko' });
  await menu.click();
  // Valikko leaves the row, and the focus goes to the list's first row.
  await expect(menu).toBeHidden();
  await expect(list.getByRole('button')).toHaveText([
    'Muutoksesi karttaan',
    'Tietoa Leikkipuistokartasta',
    'In English',
  ]);
  await expect(list.getByRole('button', { name: 'Muutoksesi karttaan' })).toBeFocused();

  // Back from a page returns to its row in the list.
  await list.getByRole('button', { name: 'Tietoa Leikkipuistokartasta' }).click();
  await goHome(page);
  await expect(list.getByRole('button', { name: 'Tietoa Leikkipuistokartasta' })).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  await expect(menu).toBeFocused();
  // The sidebar stays open.
  await expect(sidebar(page)).toBeVisible();

  await menu.click();
  await expect(list).toBeVisible();
  await page.locator('canvas.maplibregl-canvas').click({ position: { x: 600, y: 300 } });
  await expect(list).toBeHidden();
  await expect(menu).toBeVisible();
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

test('the about page links to the privacy notice', async ({ page }) => {
  await page.goto('/');
  const about = await openPage(page, 'Tietoa Leikkipuistokartasta');
  const link = about.getByRole('button', { name: 'Tietosuoja' });
  await link.click();
  const privacy = sidebar(page).getByRole('region', { name: 'Tietosuoja' });
  await expect(privacy.getByRole('heading', { name: 'Rekisterinpitäjä' })).toBeVisible();
  await expect(privacy.getByRole('link', { name: 'leikkipuistokartta@vjoe.fi' })).toHaveAttribute(
    'href',
    'mailto:leikkipuistokartta@vjoe.fi',
  );
  await expect(
    privacy.getByRole('link', { name: 'Tietosuojavaltuutetun toimisto' }),
  ).toHaveAttribute('href', 'https://tietosuoja.fi/');

  // Back returns to the about page, at the privacy notice's row.
  await goHome(page);
  await expect(link).toBeFocused();
  await expect(about.getByRole('heading', { name: 'Rekisterinpitäjä' })).toBeHidden();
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
  await expect(home(page)).toBeVisible();
  await expect(filters).toBeHidden();
  await expect(page).toHaveURL(/#12\/60\.2\/24\.9$/);
  // Never closed, the sidebar opens at the next start too.
  expect(await storedSetting(page, 'sidebarOpen')).not.toBe(false);
});

test('Escape goes back home from a page, and then closes the sidebar', async ({ page }) => {
  await page.goto('/#12/60.2/24.9');
  const filters = await openPage(page, 'Suodattimet');
  // The sidebar hears Escape once the focus has moved from the removed row to the page.
  await expect(sidebar(page).getByRole('heading', { name: 'Suodattimet' })).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(filters).toBeHidden();
  await expect(home(page)).toBeVisible();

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
  const filters = await openPage(page, 'Suodattimet');
  await goHome(page);
  await expect(home(page)).toBeVisible();
  await expect(filters).toBeHidden();
});

test('the language changes and stays', async ({ page }) => {
  await page.goto('/');
  await openSidebar(page);
  await sidebar(page).getByRole('button', { name: 'Valikko' }).click();
  await sidebar(page).getByRole('button', { name: 'In English' }).click();

  const english = page.getByRole('complementary', { name: 'Search, filters and statistics' });
  await expect(page.getByRole('searchbox', { name: 'Search for a playground' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  // The new map's controls are in English too.
  await expect(page.getByRole('button', { name: 'Zoom in' })).toBeVisible();
  await expect.poll(() => storedSetting(page, 'language')).toBe('en');

  await page.reload();
  await expect(page.getByRole('searchbox', { name: 'Search for a playground' })).toBeVisible();
  await english.getByRole('button', { name: 'Menu' }).click();
  await english.getByRole('button', { name: 'Suomeksi' }).click();
  await expect(home(page)).toBeVisible();
});
