import { details, expect, openPage, storedSetting, storedVisit, test } from './fixtures.ts';

test('ratings are saved', async ({ page }) => {
  await page.goto('/#p=3');
  const panel = details(page);
  await expect(panel.getByRole('heading', { name: 'Leikkipaikka Siltalanpuisto' })).toBeVisible();

  await panel.getByRole('checkbox', { name: 'Vierailtu' }).check();
  await panel.getByRole('radio', { name: '4 tähteä' }).check();
  await expect.poll(() => storedVisit(page, 3)).toMatchObject({ rating: 4 });

  await page.reload();
  await expect(panel.getByRole('radio', { name: '4 tähteä' })).toBeChecked();
  await expect(panel.getByRole('checkbox', { name: 'Vierailtu' })).toBeChecked();

  await panel.getByRole('button', { name: 'Sulje' }).click();

  // The list shows the rating.
  const list = await openPage(page, 'Lähimmät leikkipaikat');
  const row = list.getByRole('button', { name: /^Leikkipaikka Siltalanpuisto/ });
  await expect(row.getByRole('img', { name: '4 tähteä' })).toBeVisible();

  // The "my rating at least 4" filter keeps it on the map and hides the other two.
  const side = await openPage(page, 'Kaikki suodattimet');
  const rating = side.getByRole('combobox', { name: 'Oma arvio' });
  await rating.selectOption({ label: '5 tähteä' });
  await expect(side.getByText('Kartalla 0 / 3 leikkipaikkaa')).toBeVisible();
  await rating.selectOption({ label: 'Vähintään 4 tähteä' });
  await expect(side.getByText('Kartalla 1 / 3 leikkipaikkaa')).toBeVisible();

  // The filter is saved too.
  await expect.poll(() => storedSetting(page, 'filters')).toEqual({ rating: 4 });
  // The closed playground leaves the URL after a pause. Reloading before that would open it.
  await expect(page).not.toHaveURL(/p=3/);
  await page.reload();
  await openPage(page, 'Kaikki suodattimet');
  await expect(rating).toHaveValue('4');
  await expect(side.getByText('Kartalla 1 / 3 leikkipaikkaa')).toBeVisible();
});
