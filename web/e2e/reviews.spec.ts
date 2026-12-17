import { details, expect, openPage, test } from './fixtures.ts';

test('a playground links its reviews on other sites, and a filter keeps those', async ({
  page,
}) => {
  // Siltalanpuisto has a review on Pienten Helsinki. It opens in a new tab.
  await page.goto('/#p=3');
  const panel = details(page);
  const reviews = panel.getByRole('region', { name: 'Arviot muilla sivustoilla' });
  const link = reviews.getByRole('link', { name: 'Pienten Helsinki' });
  await expect(link).toHaveAttribute(
    'href',
    'https://www.pientenhelsinki.fi/siltalanpuiston-leikkipaikka/',
  );
  await expect(link).toHaveAttribute('target', '_blank');

  // Soihtu has none, so the section isn't there.
  await page.goto('/#p=2');
  await expect(panel.getByRole('heading', { name: 'Leikkipuisto Soihtu' })).toBeVisible();
  await expect(panel.getByText('Arviot muilla sivustoilla')).toBeHidden();
  await panel.getByRole('button', { name: 'Sulje' }).click();

  const filters = await openPage(page, 'Suodattimet');
  await filters.getByText('Arvio toisella sivustolla', { exact: true }).click();
  await expect(filters.getByText('Kartalla 1 / 3 leikkipaikkaa')).toBeVisible();
});
