import { readFile } from 'node:fs/promises';
import { details, expect, openPage, storedEdit, test, today } from './fixtures.ts';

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
