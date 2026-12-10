// The sidebar: search, filters and the user's progress (plan step 21).
//
// On a wide screen it is a column beside the map, which the details panel takes over while a
// playground is open. On a phone it covers the map, and choosing a playground in it shows the
// map again. A button on the map opens it.
//
// The home page has the search, the user's progress, the main filters and a list of the other
// pages: all filters, statistics, the user's changes to the map, their data and the page about
// the app. The about page links to the legend of the map's symbols. A page opens in the
// sidebar, and the back button or Escape returns to where it was opened.

import {
  ArrowLeft,
  ChartColumn,
  ChevronRight,
  HardDrive,
  type IconNode,
  Info,
  MapPinPen,
  Menu,
  Search,
  Shapes,
  SlidersHorizontal,
  X,
} from 'lucide';
import type { TargetedEvent, TargetedKeyboardEvent } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { type Lang, lang, t } from '../i18n';
import { Icon } from '../icon';
import {
  edits,
  filters,
  lastBackupAt,
  masterById,
  placing,
  playgrounds,
  type SidebarPage,
  selectedId,
  shown,
  sidebarOpen,
  sidebarPage,
  visitedIds,
  visits,
  wide,
} from '../state';
import { daysSince } from '../store/backup';
import { pendingEdits } from '../store/edits';
import { saveSetting } from '../store/local';
import { About } from './about';
import { EditsSection } from './edits-section';
import { FilterSection, HomeFilters } from './filter-section';
import { isFiltered } from './filters';
import { InstallReminder } from './install-hint';
import { Legend } from './legend';
import { BackupReminder, MyDataSection } from './my-data';
import { goHome, openPage } from './navigation';
import { chooseResult, firstResult, query, SearchResults } from './search-results';
import {
  FinlandSection,
  MunicipalitySection,
  StatsFilterToggle,
  VisitedSection,
  YearSection,
} from './stats-sections';

/** The pages besides home: their icons and titles. */
const PAGES: Record<Exclude<SidebarPage, 'home'>, { icon: IconNode; title: () => string }> = {
  filters: { icon: SlidersHorizontal, title: () => t('allFilters') },
  stats: { icon: ChartColumn, title: () => t('stats') },
  edits: { icon: MapPinPen, title: () => t('editsTitle') },
  data: { icon: HardDrive, title: () => t('myData') },
  about: { icon: Info, title: () => t('aboutTitle') },
  legend: { icon: Shapes, title: () => t('legendTitle') },
};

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

  // Escape clears the search, goes back home from a page, or closes the sidebar where it
  // covers the map. In a dialog, it closes only the dialog.
  const onKeyDown = (event: TargetedKeyboardEvent<HTMLElement>) => {
    const inDialog = event.target instanceof Element && event.target.closest('dialog');
    if (event.key !== 'Escape' || event.defaultPrevented || inDialog) return;
    if (page === 'home' && query.value) query.value = '';
    else if (page !== 'home') goHome();
    else if (!wide.value) closeSidebar();
    else return;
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
        <h1 id="sidebar-title" ref={heading} tabIndex={-1}>
          {page === 'home' ? 'Leikkipuistokartta' : PAGES[page].title()}
        </h1>
        {/* On home only: a long page title needs the room. */}
        {page === 'home' && <LanguageButton />}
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
  if (data && query.value.trim()) {
    return (
      <>
        <SearchField />
        <SearchResults data={data} />
      </>
    );
  }
  return (
    <>
      <SearchField />
      <InstallReminder />
      <BackupReminder />
      {data ? <VisitedSection data={data} /> : !failed && <p role="status">{t('loading')}</p>}
      {data && <HomeFilters />}
      <nav class="nav" aria-label={t('sidebar')}>
        <ul>
          {/* Only the user's data shows when the playgrounds failed to load. */}
          {data && <NavRow page="filters" value={filtersValue()} />}
          {data && <NavRow page="stats" />}
          {data && <NavRow page="edits" value={editsValue()} />}
          <NavRow page="data" value={dataValue()} />
          <NavRow page="about" />
        </ul>
      </nav>
    </>
  );
}

function Page({ page, failed }: { page: Exclude<SidebarPage, 'home'>; failed: boolean }) {
  const data = playgrounds.value;
  if (page === 'data') return <MyDataSection />;
  if (page === 'legend') return <Legend />;
  if (page === 'about') return <About />;
  if (!data) return failed ? null : <p role="status">{t('loading')}</p>;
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

/** A row that opens a page, with its icon, its title and what it holds now. */
function NavRow({ page, value }: { page: Exclude<SidebarPage, 'home'>; value?: string }) {
  const { icon, title } = PAGES[page];
  return (
    <li>
      <button type="button" class="nav-row" data-page={page} onClick={() => openPage(page)}>
        <Icon icon={icon} size={22} />
        <span class="nav-text">
          <span class="nav-title">{title()}</span>
          {value && <span class="nav-value">{value}</span>}
        </span>
        <Icon icon={ChevronRight} size={20} />
      </button>
    </li>
  );
}

/** How many playgrounds show, while filters hide some. */
function filtersValue(): string | undefined {
  const total = playgrounds.value?.features.length ?? 0;
  return isFiltered(filters.value) ? t('showing')(shown.value.length, total) : undefined;
}

/** How many changes wait to be sent. */
function editsValue(): string | undefined {
  const pending = pendingEdits(edits.value.values(), masterById.value).length;
  return pending > 0 ? t('editsCount')(pending) : undefined;
}

/** When the last backup was, once there is something to back up. */
function dataValue(): string | undefined {
  const last = lastBackupAt.value;
  if (last !== undefined) return t('backupAge')(daysSince(last, new Date()));
  return visits.value.size > 0 || edits.value.size > 0 ? t('noBackupShort') : undefined;
}

/** Changes the language to the other one, and names it in that language. */
function LanguageButton() {
  const other: Lang = lang.value === 'fi' ? 'en' : 'fi';
  return (
    <button
      type="button"
      class="link-button language"
      lang={other}
      onClick={() => {
        lang.value = other;
        void saveSetting('language', other);
      }}
    >
      {t('otherLanguage')}
    </button>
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

/**
 * The button on the map that opens the sidebar. While filters hide playgrounds, it says how
 * many show, so that a filter saved long ago doesn't go unnoticed.
 */
export function SidebarButton() {
  const total = playgrounds.value?.features.length;
  const filtered = total !== undefined && isFiltered(filters.value);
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
      {filtered && <span>{t('showing')(shown.value.length, total)}</span>}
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
  rememberOpen(false);
  // Back to the button that opens it again, once that shows.
  setTimeout(() => document.querySelector<HTMLElement>('.sidebar-button')?.focus());
}
