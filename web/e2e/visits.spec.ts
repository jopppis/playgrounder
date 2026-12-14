import {
  details,
  expect,
  markVisited,
  storedVisit,
  test,
  today,
  visitedButton,
} from './fixtures.ts';

test('visits are saved', async ({ page }) => {
  await page.goto('/#p=2');
  const panel = details(page);
  await expect(panel.getByRole('heading', { name: 'Leikkipuisto Soihtu' })).toBeVisible();

  await markVisited(panel);
  // A visited playground's days are under Kaikki tiedot, closed at first.
  const dates = panel.getByRole('region', { name: 'Käyntipäivät' }).getByRole('listitem');
  await expect(dates).toBeHidden();
  await panel.getByText('Kaikki tiedot').click();
  await expect(dates).toHaveText([formatFinnish(today())]);
  await expect.poll(() => storedVisit(page, 2)).toMatchObject({ dates: [today()] });

  await page.reload();
  await expect(panel.getByRole('heading', { name: 'Leikkipuisto Soihtu' })).toBeVisible();
  await expect(visitedButton(panel)).toBeVisible();
  await panel.getByText('Kaikki tiedot').click();
  await expect(dates).toHaveText([formatFinnish(today())]);
});

test('another day is added from a date field that the add button opens', async ({ page }) => {
  await page.goto('/#p=2');
  const panel = details(page);
  await markVisited(panel);
  await panel.getByText('Kaikki tiedot').click();
  const dates = panel.getByRole('region', { name: 'Käyntipäivät' });
  const add = dates.getByRole('button', { name: 'Lisää käynti' });
  const day = dates.getByRole('textbox', { name: 'Käyntipäivä' });
  await expect(day).toBeHidden();

  // Escape closes the field, back to its button, and the playground stays open.
  await add.click();
  await expect(day).toBeFocused();
  await expect(day).toHaveValue(today());
  await page.keyboard.press('Escape');
  await expect(day).toBeHidden();
  await expect(add).toBeFocused();
  await expect(panel.getByRole('heading', { name: 'Leikkipuisto Soihtu' })).toBeVisible();

  await add.click();
  await day.fill('2026-06-03');
  await dates.getByRole('button', { name: 'Lisää', exact: true }).click();
  await expect(dates.getByRole('listitem')).toHaveText([formatFinnish(today()), '3.6.2026']);
  await expect(day).toBeHidden();
  await expect(add).toBeFocused();
  await expect.poll(() => storedVisit(page, 2)).toMatchObject({ dates: ['2026-06-03', today()] });
});

test('unmarking a visit asks first when it would lose a rating', async ({ page }) => {
  await page.goto('/#p=2');
  const panel = details(page);
  await markVisited(panel);

  // Only today's visit: it goes at once, by keyboard too.
  await visitedButton(panel).press('Enter');
  const mark = panel.getByRole('button', { name: 'Merkitse käydyksi', pressed: false });
  await expect(mark).toBeVisible();
  await expect.poll(() => storedVisit(page, 2)).toMatchObject({ deleted: true });

  await markVisited(panel);
  await panel.getByRole('radio', { name: '4 tähteä' }).check();
  const confirm = page.getByRole('dialog', { name: 'Poistetaanko vierailu?' });

  await visitedButton(panel).click();
  await confirm.getByRole('button', { name: 'Peruuta' }).click();
  await expect(visitedButton(panel)).toBeVisible();
  await expect(panel.getByRole('radio', { name: '4 tähteä' })).toBeChecked();

  await visitedButton(panel).click();
  await confirm.getByRole('button', { name: 'Poista' }).click();
  await expect(mark).toBeVisible();
  await expect.poll(() => storedVisit(page, 2)).toMatchObject({ deleted: true });
});

/** 2026-06-03 as 3.6.2026. */
function formatFinnish(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return `${date}.${month}.${year}`;
}
