// The search field: at the top of the panel on a wide screen, and on the map on a phone.
//
// Typing opens the panel, which lists the results, and closes an open playground, whose place
// the results take. While a playground is being added, moved or edited, typing first asks
// whether to discard the form, and the query waits for the answer. A panel that typing opened closes again once the query is cleared. Enter
// goes to the first result, and the button at the end clears the query.
//
// On a wide screen a button at its end collapses the panel to the field: a chevron while the
// panel shows home, and ☰ in its place while it is collapsed, which opens it again.

import type { TargetedEvent } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { ConfirmDialog, openDialog } from '../confirm';
import { t } from '../i18n';
import { Icon } from '../icon';
import { CaretUp, List, MagnifyingGlass, X } from '../icons';
import { detailsOpen, formOpen, placing, selectedId, sidebarOpen } from '../state';
import { chooseResult, firstResult, query } from './search-results';
import { closeSidebar, openForSearch, openSidebar } from './sidebar';

export function SearchField({ toggle = false }: { toggle?: boolean }) {
  const field = useRef<HTMLInputElement>(null);
  const discard = useRef<HTMLDialogElement>(null);
  // What the user typed while a form was open, until they answer.
  const pending = useRef('');
  // Chromium gives the field its focus back as the dialog closes, but drops what the user
  // types next until the field is focused again.
  useEffect(() => {
    const dialog = discard.current;
    const refocus = () => {
      field.current?.blur();
      field.current?.focus();
    };
    dialog?.addEventListener('close', refocus);
    return () => dialog?.removeEventListener('close', refocus);
  }, []);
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
            if (!formOpen()) return search(value);
            pending.current = value;
            event.currentTarget.value = query.peek();
            openDialog(discard.current);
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
      <ConfirmDialog
        dialog={discard}
        title={t('discardTitle')}
        action={t('discard')}
        onConfirm={() => search(pending.current)}
      >
        <p>{t('searchDiscardText')}</p>
      </ConfirmDialog>
    </search>
  );
}
