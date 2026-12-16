// What every end-to-end test shares: a small playground file instead of staging's data, no
// base map, so tests need no network, and a check that the page logged no errors.

import { test as base, expect, type Locator, type Page } from '@playwright/test';

export { expect };

export const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      // No base map: the style is a plain background.
      await page.route('/data/manifest.json', (route) =>
        route.fulfill({
          json: {
            format: 1,
            playgrounds: { url: '/data/playgrounds.test.json', count: 3, updatedAt: '2026-01-01' },
          },
        }),
      );
      await page.route('/data/playgrounds.test.json', (route) =>
        route.fulfill({ path: 'e2e/fixtures/playgrounds.json' }),
      );
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      // MapLibre reports a broken style or layer as a console error.
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

/** Today in Finland as YYYY-MM-DD, as the app records visits. */
export function today(): string {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Helsinki' });
}

/** A playground's details, in the panel or the sheet. */
export function details(page: Page) {
  return page.getByRole('complementary', { name: 'Leikkipaikan tiedot' });
}

/** The sidebar: home, its pages and the search results, in the panel or the sheet. */
export function sidebar(page: Page) {
  return page.getByRole('complementary', { name: 'Haku, suodattimet ja tilastot' });
}

/** The search field, above the sidebar's home. */
export function searchField(page: Page) {
  return page.getByRole('searchbox', { name: 'Hae leikkipaikkaa' });
}

/** The sidebar's home page, by its shortcuts. */
export function home(page: Page) {
  return sidebar(page).getByRole('navigation', { name: 'Sivut' });
}

/** Opens the sidebar, unless it is open. It starts open, unless the user closed it. */
export async function openSidebar(page: Page) {
  // Once the app shows, either the sidebar or the button that opens it is there.
  const button = page.getByRole('button', { name: 'Haku, suodattimet ja tilastot' });
  await expect(button.or(sidebar(page))).toBeVisible();
  if (await button.isVisible()) await button.click();
}

/**
 * Opens a page of the sidebar, and returns the page. A reload keeps the page that was open, and
 * another page goes back home first. A page without a shortcut opens from Valikko's list.
 */
export async function openPage(page: Page, title: string) {
  await openSidebar(page);
  const region = sidebar(page).getByRole('region', { name: title });
  if (await region.isVisible()) return region;
  const back = sidebar(page).getByRole('button', { name: 'Takaisin' });
  if (await back.isVisible()) await back.click();
  const opener = sidebar(page).getByRole('button', { name: new RegExp(`^${title}`) });
  const menu = sidebar(page).getByRole('button', { name: 'Valikko' });
  await expect(opener.or(menu).first()).toBeVisible();
  if (!(await opener.isVisible())) await menu.click();
  await opener.click();
  return region;
}

/** The visit button of a playground's details, once its playground is visited. */
export function visitedButton(panel: Locator) {
  return panel.getByRole('button', { name: 'Vierailtu', pressed: true });
}

/** Marks the open playground visited, from its details. */
export async function markVisited(panel: Locator) {
  await panel.getByRole('button', { name: 'Merkitse käydyksi', pressed: false }).click();
  await expect(visitedButton(panel)).toBeVisible();
}

/** Returns the sidebar to its home page. */
export async function goHome(page: Page) {
  await sidebar(page).getByRole('button', { name: 'Takaisin' }).click();
}

/**
 * The visit the browser has stored for a playground, or null. A test waits for this before
 * reloading, because the app saves in the background and a reload could cut the write short.
 */
export function storedVisit(page: Page, playgroundId: number): Promise<unknown> {
  return stored(page, 'visits', playgroundId);
}

/** The edit the browser has stored for a playground, or null. */
export function storedEdit(page: Page, playgroundId: number): Promise<unknown> {
  return stored(page, 'edits', playgroundId);
}

/** A setting the browser has stored, or null. */
export function storedSetting(page: Page, key: string): Promise<unknown> {
  return stored(page, 'settings', key);
}

function stored(page: Page, store: string, key: string | number): Promise<unknown> {
  return page.evaluate(
    ({ store, key }) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('playgrounder');
        // The app hasn't created the database yet: don't create it for the app.
        open.onupgradeneeded = () => open.transaction?.abort();
        open.onerror = () => resolve(null);
        open.onsuccess = () => {
          const db = open.result;
          const get = db.transaction(store).objectStore(store).get(key);
          get.onsuccess = () => {
            db.close();
            resolve(get.result ?? null);
          };
          get.onerror = () => reject(get.error);
        };
      }),
    { store, key },
  );
}
