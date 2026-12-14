// The sidebar: search, filters and the user's progress.
//
// On a wide screen it is a column beside the map, which the details panel takes over while a
// playground is open. On a phone it covers the map, and choosing a playground in it shows the
// map again. A button on the map opens it.
//
// The home page has the search, the user's progress in the municipality at the map's centre,
// and shortcuts to the filters, the statistics and the user's data. A fourth, Valikko, lists the
// other pages: the playgrounds nearest to the map's centre, the user's changes to the map, the
// page about the app and the other language. The about page links to the legend of the map's
// symbols and to the sources and licences. A page opens in the sidebar, and the back button or
// Escape returns to where it was opened.

import { ArrowLeft, Languages, Menu, Search, X } from 'lucide';
import type { TargetedEvent, TargetedKeyboardEvent } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { type Lang, lang, t } from '../i18n';
import { Icon } from '../icon';
import {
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
import { chooseResult, firstResult, query, SearchResults } from './search-results';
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
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const wasOpen = useRef(open);
  const wasPage = useRef(page);

  useEffect(() => {
    // Opened by the user, or another page: keyboard and screen reader users start at the top.
    // Back, they return to what opened the page: its row on the home page, or a link.
    const from = wasPage.current;
    const opener =
      open && page !== from
        ? panel.current?.querySelector<HTMLElement>(`[data-page="${from}"]`)
        : undefined;
    if (opener) {
      opener.focus();
    } else if (open && (!wasOpen.current || page !== from)) {
      // A page opens at its top, also from far down the home page.
      if (page !== from) panel.current?.scrollTo({ top: 0 });
      heading.current?.focus({ preventScroll: true });
    }
    wasOpen.current = open;
    wasPage.current = page;
  }, [open, page]);

  // Escape clears the search, goes back home from a page, closes the list of pages, or closes
  // the sidebar from home. In a dialog, it closes only the dialog.
  const onKeyDown = (event: TargetedKeyboardEvent<HTMLElement>) => {
    const inDialog = event.target instanceof Element && event.target.closest('dialog');
    if (event.key !== 'Escape' || event.defaultPrevented || inDialog) return;
    if (page === 'home' && query.value) query.value = '';
    else if (page !== 'home') goHome();
    else if (menuOpen.value) closeMenu();
    else closeSidebar();
    event.preventDefault();
  };

  return (
    <aside
      ref={panel}
      class="sidebar panel"
      aria-label={t('sidebar')}
      hidden={!open}
      onKeyDown={onKeyDown}
    >
      <div class="panel-head">
        {page !== 'home' && (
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
        {/* On home, the app's name is for screen readers, and the search takes its place. */}
        <h1
          id="sidebar-title"
          ref={heading}
          tabIndex={-1}
          class={page === 'home' ? 'visually-hidden' : undefined}
        >
          {page === 'home' ? 'Leikkipuistokartta' : PAGES[page].title()}
        </h1>
        {page === 'home' && <SearchField />}
        <button
          type="button"
          class="icon-button"
          aria-label={t('close')}
          title={t('close')}
          onClick={closeSidebar}
        >
          <Icon icon={X} size={22} />
        </button>
      </div>
      {page === 'home' ? (
        <Home failed={failed} />
      ) : (
        <section class="page" aria-labelledby="sidebar-title">
          <Page page={page} failed={failed} />
        </section>
      )}
    </aside>
  );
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
    if (takeMenuFocus()) list.current?.querySelector<HTMLElement>('button')?.focus();
  }, []);
  return (
    <nav class="nav" aria-label={t('menu')}>
      <ul ref={list}>
        {loaded && <NavRow page="nearest" />}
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
        <Icon icon={Languages} size={22} />
        <span class="nav-text">
          <span class="nav-title">{t('otherLanguage')}</span>
        </span>
      </button>
    </li>
  );
}

/** Enter goes to the first result. The button at the end clears the query. */
function SearchField() {
  const field = useRef<HTMLInputElement>(null);
  const onSubmit = (event: TargetedEvent<HTMLFormElement>) => {
    event.preventDefault();
    const target = firstResult();
    if (target) chooseResult(target);
  };
  return (
    <search>
      <form class="search" onSubmit={onSubmit}>
        <Icon icon={Search} size={18} />
        <input
          ref={field}
          type="search"
          aria-label={t('search')}
          placeholder={t('searchPlaceholder')}
          value={query.value}
          onInput={(event) => {
            query.value = event.currentTarget.value;
          }}
          enterKeyHint="search"
          autocomplete="off"
          spellcheck={false}
        />
        {query.value && (
          <button
            type="button"
            class="icon-button clear"
            aria-label={t('clearSearch')}
            title={t('clearSearch')}
            onClick={() => {
              query.value = '';
              field.current?.focus();
            }}
          >
            <Icon icon={X} size={20} />
          </button>
        )}
      </form>
    </search>
  );
}

/** The button on the map that opens the sidebar. */
export function SidebarButton() {
  return (
    <button
      type="button"
      class="sidebar-button"
      hidden={sidebarOpen.value}
      title={t('sidebar')}
      onClick={openSidebar}
    >
      <Icon icon={Menu} size={24} />
      <span class="visually-hidden">{t('sidebar')}</span>
    </button>
  );
}

function openSidebar() {
  placing.value = undefined;
  // On a wide screen, the open playground's details would cover it.
  if (wide.peek()) selectedId.value = undefined;
  sidebarOpen.value = true;
  rememberOpen(true);
}

/** Beside the map, the sidebar opens at start where the user left it open. */
function rememberOpen(open: boolean) {
  if (wide.peek()) void saveSetting('sidebarOpen', open);
}

function closeSidebar() {
  sidebarOpen.value = false;
  menuOpen.value = false;
  rememberOpen(false);
  // Back to the button that opens it again, once that shows.
  setTimeout(() => document.querySelector<HTMLElement>('.sidebar-button')?.focus());
}
