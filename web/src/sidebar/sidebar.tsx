// The sidebar: search, filters and the user's progress (plan step 21).
//
// On a wide screen it is a column beside the map, which the details panel takes over while a
// playground is open. On a phone it covers the map, and choosing a playground in it shows the
// map again. A button on the map opens it.

import { Menu, Search, X } from 'lucide';
import type { TargetedEvent, TargetedKeyboardEvent } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { t } from '../i18n';
import { Icon } from '../icon';
import {
  filters,
  goTo,
  placing,
  playgrounds,
  selectedId,
  shown,
  sidebarOpen,
  wide,
} from '../state';
import { EditsSection } from './edits-section';
import { FilterSection } from './filter-section';
import { isFiltered } from './filters';
import { BackupReminder, MyDataSection } from './my-data';
import { firstResult, query, SearchResults } from './search-results';
import { MunicipalitySection, VisitedSection, YearSection } from './stats-sections';

export function Sidebar({ failed }: { failed: boolean }) {
  const open = sidebarOpen.value;
  const data = playgrounds.value;
  const heading = useRef<HTMLHeadingElement>(null);
  const wasOpen = useRef(open);

  useEffect(() => {
    // Opened by the user: keyboard and screen reader users start at the top, as in the details.
    if (open && !wasOpen.current) heading.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);

  // Escape clears the search, or closes the sidebar where it covers the map. In a dialog, it
  // closes only the dialog.
  const onKeyDown = (event: TargetedKeyboardEvent<HTMLElement>) => {
    const inDialog = event.target instanceof Element && event.target.closest('dialog');
    if (event.key !== 'Escape' || event.defaultPrevented || inDialog) return;
    if (query.value) query.value = '';
    else if (!wide.value) closeSidebar();
    else return;
    event.preventDefault();
  };

  return (
    <aside class="sidebar panel" aria-label={t('sidebar')} hidden={!open} onKeyDown={onKeyDown}>
      <div class="panel-head">
        <h1 ref={heading} tabIndex={-1}>
          Leikkipuistokartta
        </h1>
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
      <SearchField />
      {data && query.value.trim() ? (
        <SearchResults data={data} />
      ) : (
        <>
          <BackupReminder />
          {data ? (
            <>
              <VisitedSection data={data} />
              <FilterSection data={data} />
              <MunicipalitySection data={data} />
              <YearSection />
              <EditsSection />
            </>
          ) : (
            !failed && <p role="status">{t('loading')}</p>
          )}
          {/* Also when the playgrounds failed to load: the user's data is still here. */}
          <MyDataSection />
        </>
      )}
    </aside>
  );
}

/** Enter goes to the first result. */
function SearchField() {
  const onSubmit = (event: TargetedEvent<HTMLFormElement>) => {
    event.preventDefault();
    const target = firstResult();
    if (target) goTo(target);
  };
  return (
    <search>
      <form class="search" onSubmit={onSubmit}>
        <Icon icon={Search} size={18} />
        <input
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
      <Icon icon={Menu} size={20} />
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
}

function closeSidebar() {
  sidebarOpen.value = false;
  // Back to the button that opens it again, once that shows.
  setTimeout(() => document.querySelector<HTMLElement>('.sidebar-button')?.focus());
}
