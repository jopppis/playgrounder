// The layout on a phone (boards 1 to 6 and 13 of docs/map-layout-plan.md): the search field on
// the map, and one bottom sheet over it, which holds one of:
//
// - home, low: the progress and the shortcuts. Valikko, or dragging it higher, raises it with
//   the list of pages.
// - a page, at its own height, up to the screen's.
// - the search results, at full height.
// - a playground, low, then full when dragged up.
//
// Sulje at the sheet's top right, or dragging it down, closes it. ☰ at the end of the search
// field then opens it again. The map counts its centre in the part above the settled sheet.

import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { Details } from '../details/details';
import { askToDiscard } from '../discard';
import { t } from '../i18n';
import { SearchField } from '../sidebar/search-field';
import { query } from '../sidebar/search-results';
import { closeSidebar, onPanelKeyDown, Sidebar } from '../sidebar/sidebar';
import {
  detailsOpen,
  mapInset,
  menuOpen,
  placing,
  selectedId,
  sidebarOpen,
  sidebarPage,
} from '../state';
import { type SheetHeight, SnapSheet } from './snap-sheet';

/** The search field at the top of the map, with ☰ at its end while the sheet is closed. */
export function PhoneSearch({ failed }: { failed: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  // Escape from the search field as from the sheet. A listener, as the element is no control.
  useEffect(() => {
    const el = root.current;
    el?.addEventListener('keydown', onPanelKeyDown);
    return () => el?.removeEventListener('keydown', onPanelKeyDown);
  }, []);
  return (
    <div ref={root} class="phone-search">
      <SearchField toggle={!sidebarOpen.value && !detailsOpen.value} />
      {failed && <p role="alert">{t('loadFailed')}</p>}
    </div>
  );
}

export function PhoneSheet({ failed }: { failed: boolean }) {
  const details = detailsOpen.value;
  const open = sidebarOpen.value || details;
  const searching = query.value.trim() !== '';
  const page = sidebarPage.value;
  const tall = searching || page !== 'home' || menuOpen.value;
  const want: SheetHeight = !open ? 'closed' : !details && tall ? 'full' : 'low';
  const content = `${details ? `playground ${selectedId.value ?? 'new'}` : searching ? 'search' : page} ${kept.value}`;

  useEffect(
    () => () => {
      mapInset.value = { left: 0, bottom: 0 };
    },
    [],
  );

  return (
    <div class="sheet-root" inert={!open}>
      <SnapSheet
        want={want}
        content={content}
        onSettle={(visible) => {
          if (visible !== mapInset.peek().bottom) mapInset.value = { left: 0, bottom: visible };
        }}
        onClose={close}
        onPull={open && !details && !tall ? pullMenu : undefined}
      >
        {details ? <Details failed={failed} /> : <Sidebar failed={failed} />}
      </SnapSheet>
    </div>
  );
}

/** Dragged higher, home opens the list of pages. The focus stays, unlike from Valikko. */
function pullMenu() {
  menuOpen.value = true;
}

/** How many times the user kept a form they dragged shut. Each time the sheet rises again. */
const kept = signal(0);

/**
 * Dragged shut: the playground closes, and so does the sheet. A form asks first, and the sheet
 * rises again if the user keeps it.
 */
function close() {
  askToDiscard(
    () => {
      selectedId.value = undefined;
      placing.value = undefined;
      closeSidebar();
    },
    () => {
      kept.value++;
    },
  );
}
