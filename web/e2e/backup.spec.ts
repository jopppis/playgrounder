import { readFile } from 'node:fs/promises';
import {
  details,
  expect,
  goHome,
  markVisited,
  openPage,
  sidebar,
  storedEdit,
  storedSetting,
  storedVisit,
  test,
  today,
  visitedButton,
} from './fixtures.ts';

test('a backup brings visits and ratings back, and deleting the data removes them', async ({
  page,
}) => {
  // Siltalanpuisto, in Helsinki. The home page counts Helsinki's two playgrounds.
  await page.goto('/#p=3');
  const panel = details(page);
  await markVisited(panel);
  await panel.getByRole('radio', { name: '4 tähteä' }).check();
  await expect.poll(() => storedVisit(page, 3)).toMatchObject({ rating: 4 });
  await panel.getByRole('button', { name: 'Sulje' }).click();

  const myData = await openPage(page, 'Omat tiedot');
  await expect(myData.getByText('Et ole vielä tehnyt varmuuskopiota.')).toBeVisible();
  const downloading = page.waitForEvent('download');
  await myData.getByRole('button', { name: 'Vie varmuuskopio' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(`leikkipuistokartta-backup-${today()}.json`);
  const path = await download.path();
  expect(JSON.parse(await readFile(path, 'utf8'))).toMatchObject({
    format: 'playgrounder-backup',
    version: 1,
    visits: [{ playgroundId: 3, dates: [today()], rating: 4 }],
  });
  await expect(myData.getByText('Viimeisin varmuuskopio tehtiin tänään.')).toBeVisible();

  // The browser clears the site's data.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Storage.clearDataForOrigin', {
    origin: new URL(page.url()).origin,
    storageTypes: 'indexeddb',
  });
  // The closed playground leaves the URL after a pause. Reloading before that would open it.
  await expect(page).not.toHaveURL(/p=3/);
  await page.reload();
  // The reload kept the page.
  await expect(myData.getByRole('button', { name: 'Vie varmuuskopio' })).toBeHidden();
  await goHome(page);
  await expect(sidebar(page).getByText('0 / 2')).toBeVisible();
  await openPage(page, 'Omat tiedot');

  const choosing = page.waitForEvent('filechooser');
  await myData.getByRole('button', { name: 'Tuo varmuuskopio' }).click();
  await (await choosing).setFiles(path);
  const dialog = page.getByRole('dialog', { name: 'Tuodaanko varmuuskopio?' });
  await expect(dialog.getByText('1 uusi vierailu')).toBeVisible();
  await dialog.getByRole('button', { name: 'Tuo', exact: true }).click();

  await expect(myData.getByText('Varmuuskopio tuotiin.')).toBeVisible();
  // The browser held nothing else, so the file counts as its backup.
  await expect(myData.getByText('Viimeisin varmuuskopio tehtiin tänään.')).toBeVisible();
  await expect.poll(() => storedVisit(page, 3)).toMatchObject({ rating: 4 });
  await goHome(page);
  await expect(sidebar(page).getByText('1 / 2')).toBeVisible();

  // A new page load, not a hash change: the map writes its view into the hash 300 ms after it
  // moves, and that write could replace #p=3 before a reload.
  await page.goto('about:blank');
  await page.goto('/#p=3');
  await expect(visitedButton(panel)).toBeVisible();
  await expect(panel.getByRole('radio', { name: '4 tähteä' })).toBeChecked();

  // Deleting the data asks first, and then it is gone after a reload too.
  await panel.getByRole('button', { name: 'Sulje' }).click();
  await openPage(page, 'Omat tiedot');
  await myData.getByRole('button', { name: 'Poista tiedot' }).click();
  const confirm = page.getByRole('dialog', { name: 'Poistetaanko tiedot?' });
  await confirm.getByRole('button', { name: 'Poista' }).click();
  await expect(myData.getByText('Tiedot poistettiin.')).toBeVisible();
  await expect.poll(() => storedVisit(page, 3)).toBeNull();
  await goHome(page);
  await expect(sidebar(page).getByText('0 / 2')).toBeVisible();
  await expect(page).not.toHaveURL(/p=3/);
  await page.reload();
  await expect(sidebar(page).getByText('0 / 2')).toBeVisible();
  await openPage(page, 'Omat tiedot');
  await expect(myData.getByText('Et ole vielä tehnyt varmuuskopiota.')).toBeHidden();
});

test('a discarded change is no data to back up, and a backup imported after it counts as one', async ({
  page,
}) => {
  await page.goto('/#p=1');
  const panel = details(page);
  await panel.getByText('Kaikki tiedot').click();
  await panel.getByRole('checkbox', { name: 'Muokkaustila' }).check();
  await panel.getByRole('button', { name: 'Muokkaa tietoja' }).click();
  await panel.getByLabel('Nimi').fill('Testipuisto');
  await panel.getByRole('button', { name: 'Tallenna' }).click();
  await panel.getByRole('button', { name: 'Hylkää muutokset' }).click();
  await page
    .getByRole('dialog', { name: 'Hylätäänkö muutokset?' })
    .getByRole('button', { name: 'Hylkää' })
    .click();
  await expect.poll(() => storedEdit(page, 1)).toMatchObject({ deleted: true });
  await panel.getByRole('button', { name: 'Sulje' }).click();

  const myData = await openPage(page, 'Omat tiedot');
  // The tombstone can still be deleted.
  await expect(myData.getByRole('button', { name: 'Poista tiedot' })).toBeVisible();
  await expect(myData.getByText('Et ole vielä tehnyt varmuuskopiota.')).toBeHidden();
  await expect(myData.getByRole('button', { name: 'Vie varmuuskopio' })).toBeHidden();

  const at = new Date().toISOString();
  const backup = {
    format: 'playgrounder-backup',
    version: 1,
    exportedAt: at,
    visits: [{ playgroundId: 3, dates: [today()], updatedAt: at }],
    edits: [],
  };
  await myData.locator('input[type=file]').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await page
    .getByRole('dialog', { name: 'Tuodaanko varmuuskopio?' })
    .getByRole('button', { name: 'Tuo', exact: true })
    .click();
  await expect(myData.getByText('Varmuuskopio tuotiin.')).toBeVisible();
  await expect(myData.getByText('Viimeisin varmuuskopio tehtiin tänään.')).toBeVisible();
  await expect.poll(() => storedSetting(page, 'lastBackupAt')).toBe(at);
});

test('a due backup shows a reminder until closed, and a badge on Omat tiedot', async ({ page }) => {
  // A visit made 15 days ago, with no backup since.
  const now = Date.now();
  await page.clock.setFixedTime(now - 15 * 24 * 60 * 60 * 1000);
  await page.goto('/#p=3');
  const panel = details(page);
  await markVisited(panel);
  await expect.poll(() => storedVisit(page, 3)).not.toBeNull();
  await panel.getByRole('button', { name: 'Sulje' }).click();
  await expect(page).not.toHaveURL(/p=3/);
  await page.clock.setFixedTime(now);
  await page.reload();

  const reminder = sidebar(page).getByText('1 muutos ei ole varmuuskopiossa.');
  const shortcut = sidebar(page).getByRole('button', {
    name: 'Omat tiedot, varmuuskopio kannattaa tehdä',
  });
  await expect(reminder).toBeVisible();
  await expect(shortcut).toBeVisible();
  await sidebar(page).getByRole('button', { name: 'Sulje muistutus' }).click();
  await expect(reminder).toBeHidden();
  await expect.poll(() => storedSetting(page, 'backupReminderClosedAt')).toBe('');
  await page.reload();
  await expect(shortcut).toBeVisible();
  await expect(reminder).toBeHidden();

  // The badge is on the export button too, and a backup takes both away.
  await shortcut.click();
  const myData = sidebar(page).getByRole('region', { name: 'Omat tiedot' });
  const exportButton = myData.getByRole('button', { name: 'Vie varmuuskopio' });
  await expect(exportButton.locator('.badge')).toBeVisible();
  const downloading = page.waitForEvent('download');
  await exportButton.click();
  await downloading;
  await expect(exportButton.locator('.badge')).toBeHidden();
  await goHome(page);
  await expect(
    sidebar(page).getByRole('button', { name: 'Omat tiedot', exact: true }),
  ).toBeVisible();
});
