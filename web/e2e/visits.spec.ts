import { details, expect, storedVisit, test, today } from './fixtures.ts';

test('visits are saved', async ({ page }) => {
  await page.goto('/#p=2');
  const panel = details(page);
  await expect(panel.getByRole('heading', { name: 'Leikkipuisto Soihtu' })).toBeVisible();
  const visited = panel.getByRole('checkbox', { name: 'Vierailtu' });
  await expect(visited).not.toBeChecked();

  await visited.check();
  const dates = panel.getByRole('region', { name: 'Käyntipäivät' }).getByRole('listitem');
  await expect(dates).toHaveText([formatFinnish(today())]);
  await expect.poll(() => storedVisit(page, 2)).toMatchObject({ dates: [today()] });

  await page.reload();
  await expect(panel.getByRole('heading', { name: 'Leikkipuisto Soihtu' })).toBeVisible();
  await expect(visited).toBeChecked();
  await expect(dates).toHaveText([formatFinnish(today())]);
});

/** 2026-06-03 as 3.6.2026. */
function formatFinnish(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return `${date}.${month}.${year}`;
}
