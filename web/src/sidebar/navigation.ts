// Whether the sidebar is open and which page it shows, in the browser's history.
//
// - Opening a page adds a history entry, so Back, also a phone's back gesture, returns to the
//   home page.
// - Each entry records the page and whether the sidebar is open, and a reload keeps them. A
//   fresh start has neither: the sidebar starts closed, or open on a wide screen where the user
//   left it open (src/app.tsx).
// - The URL stays as the map writes it. Going back or forward changes only the page: the map's
//   current view and the open playground replace the entry's, so the map doesn't move.

import { effect } from '@preact/signals';
import { formatHash } from '../hash';
import {
  mapView,
  menuOpen,
  type SidebarPage,
  selectedId,
  sidebarOpen,
  sidebarPage,
} from '../state';

/** What an entry records. */
interface Entry {
  sidebarPage?: SidebarPage;
  sidebarOpen?: boolean;
}

function entry(): Entry {
  const state: unknown = history.state;
  return typeof state === 'object' && state !== null ? state : {};
}

/** Whether a Back or Forward that just happened moved between the sidebar's pages. */
function pageChanged(): boolean {
  const page = entry().sidebarPage;
  return page !== undefined && page !== sidebarPage.peek();
}

/**
 * Takes the sidebar's state from the history entry, as a reload left it. False on a fresh
 * start, which has none.
 */
export function restoreSidebar(): boolean {
  const { sidebarPage: page, sidebarOpen: open } = entry();
  if (open === undefined) return false;
  sidebarOpen.value = open;
  sidebarPage.value = page ?? 'home';
  return true;
}

/** Set as Valikko opens the list of pages, so that the focus moves to its first row. */
let focusMenu = false;

/** Opens the home page's list of pages, from Valikko. */
export function openMenu(): void {
  focusMenu = true;
  menuOpen.value = true;
}

/** Whether the list just opened from Valikko, and its first row should take the focus. */
export function takeMenuFocus(): boolean {
  const take = focusMenu;
  focusMenu = false;
  return take;
}

/** Closes the list, and the focus goes back to Valikko, once that shows again. */
export function closeMenu(): void {
  menuOpen.value = false;
  setTimeout(() => document.querySelector<HTMLElement>('[data-menu]')?.focus());
}

/** Opens a page, in a history entry of its own. */
export function openPage(page: Exclude<SidebarPage, 'home'>): void {
  history.pushState({ ...entry(), sidebarPage: page }, '');
  sidebarPage.value = page;
}

/** Returns to the home page: back through the history, from a page's own entry. */
export function goHome(): void {
  const page = entry().sidebarPage;
  if (page !== undefined && page !== 'home') history.back();
  else sidebarPage.value = 'home';
}

/** Keeps the entries up to date, and follows Back and Forward. Call once. */
export function trackSidebar(): void {
  const record = () => {
    const state = { ...entry(), sidebarPage: sidebarPage.value, sidebarOpen: sidebarOpen.value };
    history.replaceState(state, '');
  };
  effect(record);
  // A hash the user enters makes an entry without the state, and Back to it wouldn't return
  // to the page that was open there.
  addEventListener('hashchange', () => {
    if (entry().sidebarPage === undefined) record();
  });
  addEventListener('popstate', () => {
    // Otherwise the user changed the URL, which moves the map (src/map/map-view.tsx).
    if (!pageChanged()) return;
    const view = mapView.peek();
    if (view) {
      const hash = formatHash({ view, playground: selectedId.peek() });
      history.replaceState(history.state, '', hash || location.pathname + location.search);
    }
    const page = entry().sidebarPage ?? 'home';
    sidebarPage.value = page;
    if (page !== 'home') sidebarOpen.value = true;
  });
}
