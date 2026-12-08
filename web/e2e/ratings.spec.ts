import { details, expect, storedVisit, test } from './fixtures.ts';

// Step 21 adds the "my rating ≥ 4" filter to this test.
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
});
