import { expect, storedSetting, test } from './fixtures.ts';

test('the layers menu changes the base map, and the choice stays', async ({ page }) => {
  // Esri's aerial tiles and thumbnail, without the network.
  await page.route(/^https:\/\/server\.arcgisonline\.com\//, (route) =>
    route.fulfill({ path: 'src/map/base-map-light.webp', contentType: 'image/webp' }),
  );
  await page.goto('/');
  const layers = page.getByRole('button', { name: 'Taustakartta' });
  const menu = page.getByRole('radiogroup', { name: 'Taustakartta' });
  const map = menu.getByRole('radio', { name: 'Kartta' });
  const aerial = menu.getByRole('radio', { name: 'Ilmakuva' });

  await layers.click();
  await expect(map).toBeChecked();
  // A pointer's choice closes the menu.
  await menu.getByText('Ilmakuva').click();
  await expect(menu).toBeHidden();
  await expect.poll(() => storedSetting(page, 'base')).toBe('aerial');

  // The arrow keys choose and leave it open, and Escape closes it, back to its button.
  await layers.click();
  await expect(aerial).toBeChecked();
  await aerial.focus();
  await page.keyboard.press('ArrowUp');
  await expect(map).toBeChecked();
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(layers).toBeFocused();
  await expect.poll(() => storedSetting(page, 'base')).toBe('map');

  await layers.click();
  await menu.getByText('Ilmakuva').click();
  await expect.poll(() => storedSetting(page, 'base')).toBe('aerial');
  await page.reload();
  await layers.click();
  await expect(aerial).toBeChecked();
});
