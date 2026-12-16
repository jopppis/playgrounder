import { details, expect, storedSetting, test } from './fixtures.ts';

test('the chosen map app shows the playground from then on', async ({ page, context }) => {
  // The map apps' pages don't load in tests.
  await context.route(/^https:\/\/www\.(google\.com|openstreetmap\.org)\//, (route) =>
    route.fulfill({ body: '' }),
  );
  await page.goto('/#p=2');
  const panel = details(page);
  // Desktop Chrome on Linux lists Google Maps, its own, and OpenStreetMap.
  const directions = panel.getByRole('link', { name: 'Näytä Google Mapsissa' });
  await expect(directions).toHaveAttribute(
    'href',
    'https://www.google.com/maps/search/?api=1&query=Leikkipuisto+Soihtu+near+60.254466%2C24.930758',
  );

  // Escape closes the list and returns to its button, and the playground stays open.
  const more = panel.getByRole('button', { name: 'Valitse karttasovellus' });
  await more.click();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  const apps = page
    .getByRole('list')
    .filter({ has: page.getByRole('link', { name: 'OpenStreetMap' }) });
  await expect(apps.getByRole('link')).toHaveText(['Google Maps', 'OpenStreetMap']);
  await expect(apps.getByRole('link', { name: 'Google Maps' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(apps).toBeHidden();
  await expect(more).toBeFocused();
  await expect(panel.getByRole('heading', { name: 'Leikkipuisto Soihtu' })).toBeVisible();

  // Choosing OpenStreetMap opens it, and makes it the button's app.
  await more.click();
  const opened = context.waitForEvent('page');
  await apps.getByRole('link', { name: 'OpenStreetMap' }).click();
  expect((await opened).url()).toBe(
    'https://www.openstreetmap.org/?mlat=60.254466&mlon=24.930758#map=18/60.254466/24.930758',
  );
  await expect(apps).toBeHidden();
  await expect.poll(() => storedSetting(page, 'mapApp')).toBe('osm');

  await page.reload();
  await expect(panel.getByRole('link', { name: 'Näytä OpenStreetMapissa' })).toHaveAttribute(
    'href',
    'https://www.openstreetmap.org/?mlat=60.254466&mlon=24.930758#map=18/60.254466/24.930758',
  );
});
