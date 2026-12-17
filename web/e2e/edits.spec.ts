import { readFile } from 'node:fs/promises';
import {
  details,
  expect,
  openPage,
  searchField,
  sidebar,
  storedEdit,
  test,
  today,
} from './fixtures.ts';

test('a moved and an added playground are in the exported changes', async ({ page }) => {
  await page.goto('/#17/60.23195/24.778303&p=1');
  const panel = details(page);
  // The buttons that change a playground show only in edit mode.
  const move = panel.getByRole('button', { name: 'Muuta sijaintia' });
  await expect(move).toBeHidden();
  // Edit mode is under Kaikki tiedot.
  await panel.getByText('Kaikki tiedot').click();
  await panel.getByRole('checkbox', { name: 'Muokkaustila' }).check();
  await move.click();
  await expect(panel.getByText('Vedä tai napauta karttaa')).toBeVisible();
  // The map moves under the pin, as dragging it would. The tests never touch the map itself.
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        // After the app's own listener, which moves the map.
        addEventListener('hashchange', () => setTimeout(resolve), { once: true });
        location.hash = '#17/60.2321/24.779&p=1';
      }),
  );
  await panel.getByRole('button', { name: 'Tallenna sijainti' }).click();
  await expect(panel.getByText('Olet muuttanut tätä leikkipaikkaa.')).toBeVisible();
  const moved = { type: 'Point', coordinates: [24.779, 60.2321] };
  await expect
    .poll(() => storedEdit(page, 1))
    .toMatchObject({ op: 'update', baseRev: 1, patch: { geometry: moved } });

  // The change is still there after a reload, and the sidebar lists it.
  await page.reload();
  await panel.getByRole('button', { name: 'Sulje' }).click();
  const changes = await openPage(page, 'Muutoksesi karttaan');
  await expect(changes.getByRole('listitem')).toHaveText([
    /Tähtimöpuiston leikkipaikka.*Muutettu: sijainti/,
  ]);

  await changes.getByRole('button', { name: 'Lisää leikkipaikka' }).click();
  await expect(panel.getByRole('heading', { name: 'Uusi leikkipaikka' })).toBeVisible();
  await panel.getByLabel('Nimi').fill('Testipuisto');
  await panel.getByRole('radio', { name: 'Ei', exact: true }).check();
  await panel.getByRole('button', { name: 'Lisää', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Testipuisto' })).toBeVisible();
  await panel.getByText('Kaikki tiedot').click();
  await expect(panel.getByText('Lisäsit tämän leikkipaikan.')).toBeVisible();
  await panel.getByRole('button', { name: 'Sulje' }).click();
  await expect(changes.getByRole('listitem')).toHaveCount(2);

  // The file goes to a new GitHub issue, on the form for changes files.
  const issue = new URL(
    (await changes.getByRole('link', { name: 'Tee ilmoitus GitHubissa' }).getAttribute('href')) ??
      '',
  );
  expect(issue.origin + issue.pathname).toBe('https://github.com/jopppis/playgrounder/issues/new');
  expect(issue.searchParams.get('template')).toBe('changes.yml');
  expect(issue.searchParams.get('title')).toBe('Muutoksia leikkipaikkoihin');

  const downloading = page.waitForEvent('download');
  await changes.getByRole('button', { name: 'Vie muutokset' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(`leikkipuistokartta-changes-${today()}.json`);
  const file = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(file).toMatchObject({
    type: 'FeatureCollection',
    format: 'playgrounder-changes',
    version: 1,
    features: [
      {
        type: 'Feature',
        id: 1,
        geometry: moved,
        properties: { op: 'update', baseRev: 1, patch: { geometry: moved } },
      },
      {
        type: 'Feature',
        properties: {
          op: 'add',
          baseRev: 0,
          patch: { name: 'Testipuisto', supervised: false },
        },
      },
    ],
  });
  expect(file.features[1].id).toBeGreaterThanOrEqual(1_000_000_000);
});

test('typing in the search field asks before it closes a playground being added', async ({
  page,
}) => {
  await page.goto('/#17/60.23195/24.778303');
  const changes = await openPage(page, 'Muutoksesi karttaan');
  await changes.getByRole('button', { name: 'Lisää leikkipaikka' }).click();
  const panel = details(page);
  const heading = panel.getByRole('heading', { name: 'Uusi leikkipaikka' });
  await expect(heading).toBeVisible();
  await panel.getByLabel('Nimi').fill('Testipuisto');

  const dialog = page.getByRole('dialog', { name: 'Hylätäänkö muutokset?' });
  await searchField(page).pressSequentially('s');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Peruuta' }).click();
  // The form stays as it was, and the query waits.
  await expect(heading).toBeVisible();
  await expect(panel.getByLabel('Nimi')).toHaveValue('Testipuisto');
  await expect(searchField(page)).toHaveValue('');

  await searchField(page).pressSequentially('s');
  await dialog.getByRole('button', { name: 'Hylkää' }).click();
  await expect(heading).toBeHidden();
  await expect(searchField(page)).toHaveValue('s');
  await expect(sidebar(page).getByRole('region', { name: 'Hae leikkipaikkaa' })).toBeVisible();
});

test('Sulje and Escape ask before they close a form, and its own Peruuta does not', async ({
  page,
}) => {
  await page.goto('/#17/60.23195/24.778303&p=1');
  const panel = details(page);
  const heading = panel.getByRole('heading', { name: 'Tähtimöpuiston leikkipaikka' });
  await panel.getByText('Kaikki tiedot').click();
  await panel.getByRole('checkbox', { name: 'Muokkaustila' }).check();
  const edit = panel.getByRole('button', { name: 'Muokkaa tietoja' });
  const name = panel.getByLabel('Nimi');
  const dialog = page.getByRole('dialog', { name: 'Hylätäänkö muutokset?' });

  // The form's own Peruuta closes it at once.
  await edit.click();
  await panel.getByRole('button', { name: 'Peruuta' }).click();
  await expect(name).toBeHidden();
  await expect(dialog).toBeHidden();

  await edit.click();
  // The form's Escape listener and its open state are set after the next paint, as the heading
  // takes the focus. An Escape before that would close the form without asking.
  await expect(heading).toBeFocused();
  await name.fill('Uusi nimi');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Peruuta' }).click();
  await expect(name).toHaveValue('Uusi nimi');

  await panel.getByRole('button', { name: 'Sulje' }).click();
  await dialog.getByRole('button', { name: 'Peruuta' }).click();
  await expect(name).toHaveValue('Uusi nimi');
  await panel.getByRole('button', { name: 'Sulje' }).click();
  await dialog.getByRole('button', { name: 'Hylkää' }).click();
  await expect(heading).toBeHidden();
});
