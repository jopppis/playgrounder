// The sidebar: home, its pages and the search results. It is the panel's content on a wide
// screen (src/sidebar/panel.tsx) and the sheet's on a phone (src/sheet/phone.tsx), unless a
// playground is open. The search field is above it (src/sidebar/search-field.tsx).
//
// The home page has the user's progress in the municipality at the map's centre, and shortcuts
// to the playgrounds nearest to the map's centre, the filters, the statistics and the user's
// data. A fifth, Valikko, lists the other pages: the user's changes to the map, the page about
// the app and the other language. The about page links to the legend of the map's symbols, to
// the sources and licences and to the privacy notice. A page opens in the sidebar, and the back
// button or Escape returns to where it was opened.

import { effect } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { askToDiscard } from '../discard';
import { type Lang, lang, t } from '../i18n';
import { Icon } from '../icon';
import { ArrowLeft, Translate, X } from '../icons';
import {
  detailsOpen,
  edits,
  masterById,
  menuOpen,
  placing,
  playgrounds,
  type SidebarPage,
  selectedId,
  shown,
  sidebarOpen,
  sidebarPage,
  visitedIds,
  wide,
} from '../state';
import { pendingEdits } from '../store/edits';
import { saveSetting } from '../store/local';
import { About } from './about';
import { EditsSection } from './edits-section';
import { FilterSection } from './filter-section';
import { InstallReminder } from './install-hint';
import { Legend } from './legend';
import { Licences } from './licences';
import { BackupReminder, MyDataSection } from './my-data';
import { closeMenu, goHome, takeMenuFocus } from './navigation';
import { NearestSection } from './nearest-section';
import { NavRow, PAGES, Shortcuts } from './pages';
import { Privacy } from './privacy';
import { query, SearchResults } from './search-results';
import {
  FinlandSection,
  MunicipalitySection,
  StatsFilterToggle,
  VisitedSection,
  YearSection,
} from './stats-sections';

export function Sidebar({ failed }: { failed: boolean }) {
  const open = sidebarOpen.value;
  const page = sidebarPage.value;
  const searching = query.value.trim() !== '';
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const wasOpen = useRef(open);
  const wasPage = useRef(page);

  useEffect(() => {
    // Opened by the user, or another page: keyboard and screen reader users start at the top.
    // Back, they return to what opened the page: its row on the home page, or a link. Opened by
    // typing in the search field, the focus stays there.
    const from = wasPage.current;
    const opener =
      open && page !== from
        ? panel.current?.querySelector<HTMLElement>(`[data-page="${from}"]`)
        : undefined;
    if (opener) {
      opener.focus();
    } else if (open && (!wasOpen.current || page !== from) && !typing()) {
      // A page opens at its top, also from far down the home page.
      if (page !== from) panel.current?.scrollTo({ top: 0 });
      heading.current?.focus({ preventScroll: true });
    }
    wasOpen.current = open;
    wasPage.current = page;
  }, [open, page]);

  // Home has no bar of its own. On a wide screen the chevron at the end of the search field
  // collapses the panel, and on a phone Sulje lies at the sheet's top right.
  const home = page === 'home' || searching;
  const head = !home ? 'panel-head' : wide.value ? 'visually-hidden' : 'home-head';
  return (
    <aside
      ref={panel}
      class="sidebar panel"
      aria-label={t('sidebar')}
      hidden={!open}
      onKeyDown={onPanelKeyDown}
    >
      {/* On home, the app's name is for screen readers. */}
      <div class={head}>
        {!home && (
          <button
            type="button"
            class="icon-button back"
            aria-label={t('back')}
            title={t('back')}
            onClick={goHome}
          >
            <Icon icon={ArrowLeft} size={22} />
          </button>
        )}
        <h1
          id="sidebar-title"
          ref={heading}
          tabIndex={-1}
          class={home ? 'visually-hidden' : undefined}
        >
          {home ? 'Leikkipuistokartta' : PAGES[page].title()}
        </h1>
        {!(home && wide.value) && (
          <button
            type="button"
            class="icon-button"
            aria-label={t('close')}
            title={t('close')}
            // Beside the map, Sulje returns a page to home, and the chevron collapses the panel.
            onClick={wide.value ? goHome : closeSidebar}
          >
            <Icon icon={X} size={22} />
          </button>
        )}
      </div>
      {home ? (
        <Home failed={failed} />
      ) : (
        <section class="page" aria-labelledby="sidebar-title">
          <Page page={page} failed={failed} />
        </section>
      )}
    </aside>
  );
}

/** Whether the user is typing in the search field. */
function typing(): boolean {
  return document.activeElement?.matches('input[type="search"]') ?? false;
}

/**
 * Escape clears the search, goes back home from a page, closes the list of pages, or closes
 * the panel from home. In a dialog, it closes only the dialog, and an open playground closes
 * by itself (src/details/details.tsx).
 */
export function onPanelKeyDown(event: KeyboardEvent): void {
  const inDialog = event.target instanceof Element && event.target.closest('dialog');
  if (event.key !== 'Escape' || event.defaultPrevented || inDialog || detailsOpen.peek()) return;
  if (query.value) query.value = '';
  else if (!sidebarOpen.peek()) return;
  else if (sidebarPage.peek() !== 'home') goHome();
  else if (menuOpen.value) closeMenu();
  else closeSidebar();
  event.preventDefault();
}

function Home({ failed }: { failed: boolean }) {
  const data = playgrounds.value;
  if (data && query.value.trim()) return <SearchResults data={data} />;
  return (
    <>
      <InstallReminder />
      <BackupReminder />
      {data ? <VisitedSection data={data} /> : !failed && <p role="status">{t('loading')}</p>}
      {/* Only the user's data shows when the playgrounds failed to load. */}
      <Shortcuts loaded={data !== undefined} />
      {menuOpen.value && <MenuList loaded={data !== undefined} />}
    </>
  );
}

/**
 * Valikko's list: the pages without a shortcut, and the other language. Opened from Valikko,
 * whose button then leaves the row, the focus goes to its first row.
 */
function MenuList({ loaded }: { loaded: boolean }) {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (takeMenuFocus())
      list.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }, []);
  return (
    <nav class="nav" aria-label={t('menu')}>
      <ul ref={list}>
        {loaded && <NavRow page="edits" value={editsValue()} />}
        <NavRow page="about" />
        <LanguageRow />
      </ul>
    </nav>
  );
}

function Page({ page, failed }: { page: Exclude<SidebarPage, 'home'>; failed: boolean }) {
  const data = playgrounds.value;
  if (page === 'data') return <MyDataSection />;
  if (page === 'legend') return <Legend />;
  if (page === 'licences') return <Licences />;
  if (page === 'privacy') return <Privacy />;
  if (page === 'about') return <About />;
  if (!data) return failed ? null : <p role="status">{t('loading')}</p>;
  if (page === 'nearest') return <NearestSection data={data} />;
  if (page === 'filters') return <FilterSection data={data} />;
  if (page === 'edits') return <EditsSection />;
  return (
    <>
      <StatsFilterToggle />
      <FinlandSection />
      {visitedIds.value.size > 0 ? (
        <>
          <MunicipalitySection data={data} />
          <YearSection />
        </>
      ) : (
        <p>{t('noStats')}</p>
      )}
    </>
  );
}

/** How many changes wait to be sent. */
function editsValue(): string | undefined {
  const pending = pendingEdits(edits.value.values(), masterById.value).length;
  return pending > 0 ? t('editsCount')(pending) : undefined;
}

/** Changes the language to the other one: a row in the list of pages, in that language. */
function LanguageRow() {
  const other: Lang = lang.value === 'fi' ? 'en' : 'fi';
  return (
    <li>
      <button
        type="button"
        class="nav-row"
        lang={other}
        onClick={() => {
          lang.value = other;
          void saveSetting('language', other);
        }}
      >
        <Icon icon={Translate} size={22} />
        <span class="nav-text">
          <span class="nav-title">{t('otherLanguage')}</span>
        </span>
      </button>
    </li>
  );
}

/** Opens the panel. It opens at the next start too. On a wide screen it asks before it closes a form. */
export function openSidebar(): void {
  askToDiscard(showSidebar);
}

function showSidebar(): void {
  openedBySearch = false;
  placing.value = undefined;
  // On a wide screen, the open playground's details would cover it.
  if (wide.peek()) selectedId.value = undefined;
  sidebarOpen.value = true;
  void saveSetting('sidebarOpen', true);
}

/** Closes the panel, to the search field. It starts closed next time too. */
export function closeSidebar(): void {
  openedBySearch = false;
  sidebarOpen.value = false;
  menuOpen.value = false;
  void saveSetting('sidebarOpen', false);
  // Back to the button that opens it again, once that shows.
  setTimeout(() => document.querySelector<HTMLElement>('.panel-toggle')?.focus());
}

/** Whether the panel is open only for the search results, as typing opened it. */
let openedBySearch = false;

/**
 * Opens the closed panel for the search results, while there is a query. Clearing it closes the
 * panel again, as it was. The saved setting stays as the user left it.
 */
export function openForSearch(): void {
  if (sidebarOpen.peek()) return;
  placing.value = undefined;
  sidebarOpen.value = true;
  openedBySearch = true;
}

effect(() => {
  if (query.value !== '' || !openedBySearch) return;
  openedBySearch = false;
  sidebarOpen.value = false;
  menuOpen.value = false;
});
