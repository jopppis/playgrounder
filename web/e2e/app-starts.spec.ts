import { expect, test } from '@playwright/test';

test('app starts', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Leikkipuistokartta' })).toBeVisible();
});
