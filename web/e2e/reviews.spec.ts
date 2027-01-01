import { details, expect, openPage, storedEdit, test } from './fixtures.ts';

test('a playground links its reviews on other sites, and a filter keeps those on a site', async ({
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
  const reviewed = filters.getByLabel('Arvio toisella sivustolla');
  await reviewed.selectOption({ label: 'Millä tahansa sivustolla' });
  await expect(filters.getByText('Kartalla 1 / 3 leikkipaikkaa')).toBeVisible();
  // The sites to choose from are those some playground has a review on.
  await expect(reviewed.getByRole('option')).toHaveText([
    'Kaikki leikkipaikat',
    'Millä tahansa sivustolla',
    'Pienten Helsinki',
  ]);
  await reviewed.selectOption({ label: 'Pienten Helsinki' });
  await expect(filters.getByText('Kartalla 1 / 3 leikkipaikkaa')).toBeVisible();
  await reviewed.selectOption({ label: 'Kaikki leikkipaikat' });
  await expect(filters.getByText('Kartalla 3 leikkipaikkaa')).toBeVisible();
});

test('the review links can be changed in edit mode', async ({ page }) => {
  await page.goto('/#p=3');
  const panel = details(page);
  await panel.getByText('Kaikki tiedot').click();
  await panel.getByRole('checkbox', { name: 'Muokkaustila' }).check();
  await panel.getByRole('button', { name: 'Muokkaa tietoja' }).click();

  // The form lists the link, and the address of another site's page is refused.
  const links = panel.getByRole('group', { name: 'Arviot muilla sivustoilla' });
  await expect(links.getByRole('listitem')).toHaveText([/Pienten Helsinki/]);
  const address = links.getByLabel('Arvion osoite');
  await address.fill('https://example.com/siltalanpuisto');
  await links.getByRole('button', { name: 'Lisää linkki' }).click();
  await expect(links.getByRole('alert')).toContainText('Osoite ei ole arvio');
  await expect(links.getByRole('listitem')).toHaveCount(1);

  // A Sandis page is added, written as Sandis writes it, and the old link removed.
  await address.fill('https://sandis.co/location/1/siltalanpuisto#arviot');
  await address.press('Enter');
  await links.getByRole('button', { name: 'Poista linkki: Pienten Helsinki' }).click();
  await expect(links.getByRole('listitem')).toHaveText([/Sandis/]);
  await panel.getByRole('button', { name: 'Tallenna' }).click();

  const reviews = panel.getByRole('region', { name: 'Arviot muilla sivustoilla' });
  await expect(reviews.getByRole('link')).toHaveText(['Sandis']);
  await expect(reviews.getByRole('link')).toHaveAttribute(
    'href',
    'https://www.sandis.co/location/1/siltalanpuisto',
  );
  await expect
    .poll(() => storedEdit(page, 3))
    .toMatchObject({
      op: 'update',
      baseRev: 1,
      patch: {
        reviews: {
          add: ['https://www.sandis.co/location/1/siltalanpuisto'],
          remove: ['https://www.pientenhelsinki.fi/siltalanpuiston-leikkipaikka/'],
        },
      },
    });

  // A typed address that isn't added yet is saved too.
  await panel.getByRole('button', { name: 'Muokkaa tietoja' }).click();
  await address.fill('https://www.pientenhelsinki.fi/siltalanpuiston-leikkipaikka');
  await panel.getByRole('button', { name: 'Tallenna' }).click();
  await expect(reviews.getByRole('link')).toHaveText(['Pienten Helsinki', 'Sandis']);

  await panel.getByRole('button', { name: 'Sulje' }).click();
  const changes = await openPage(page, 'Muutoksesi karttaan');
  await expect(changes.getByRole('listitem')).toHaveText([
    /Leikkipaikka Siltalanpuisto.*Muutettu: linkit arvioihin/,
  ]);
});
