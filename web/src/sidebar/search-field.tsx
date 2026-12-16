// The search field: at the top of the panel on a wide screen, and on the map on a phone.
//
// Typing opens the panel, which lists the results, and closes an open playground, whose place
// the results take. While a playground is being added, moved or edited, typing first asks
// whether to discard the form (src/discard.tsx), and the query waits for the answer. A panel
// that typing opened closes again once the query is cleared. Enter goes to the first result,
// and the button at the end clears the query.
//
// On a wide screen a button at its end collapses the panel to the field: a chevron while the
// panel shows home, and ☰ in its place while it is collapsed, which opens it again.

import type { TargetedEvent } from 'preact';
import { useRef } from 'preact/hooks';
import { askToDiscard } from '../discard';
import { t } from '../i18n';
import { Icon } from '../icon';
import { CaretUp, List, MagnifyingGlass, X } from '../icons';
import { detailsOpen, formOpen, placing, selectedId, sidebarOpen } from '../state';
import { chooseResult, firstResult, query } from './search-results';
import { closeSidebar, openForSearch, openSidebar } from './sidebar';

export function SearchField({ toggle = false }: { toggle?: boolean }) {
  const field = useRef<HTMLInputElement>(null);
  const search = (value: string) => {
    query.value = value;
    if (detailsOpen.peek()) {
      selectedId.value = undefined;
      placing.value = undefined;
    }
    openForSearch();
  };
  const onSubmit = (event: TargetedEvent<HTMLFormElement>) => {
    event.preventDefault();
    const target = firstResult();
    if (target) chooseResult(target);
  };
  const open = sidebarOpen.value;
  return (
    <search>
      <form class="search" onSubmit={onSubmit}>
        <Icon icon={MagnifyingGlass} size={18} />
        <input
          ref={field}
          type="search"
          aria-label={t('search')}
          placeholder={t('searchPlaceholder')}
          value={query.value}
          onInput={(event) => {
            const value = event.currentTarget.value;
            // Until the user answers, the field shows the query as it was.
            if (formOpen()) event.currentTarget.value = query.peek();
            askToDiscard(() => search(value));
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
        {toggle && (
          <button
            type="button"
            class="icon-button panel-toggle"
            aria-label={open ? t('collapse') : t('sidebar')}
            title={open ? t('collapse') : t('sidebar')}
            aria-expanded={open}
            onClick={open ? closeSidebar : openSidebar}
          >
            <Icon icon={open ? CaretUp : List} size={22} />
          </button>
        )}
      </form>
    </search>
  );
}
