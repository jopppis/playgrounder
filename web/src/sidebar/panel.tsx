// The panel on a wide screen, over the map at its top left. It has the app's name and the search
// field at its top, then one of:
//
// - home: the progress and the shortcuts, with Valikko's list below them, or the search
//   results. The panel is as tall as they are.
// - a page or a playground, which grow the panel to the window's full height. The map then
//   counts its centre in the part beside the panel.
// - nothing: the chevron at the end of the search field collapses the panel to the field.

import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { Details } from '../details/details';
import { t } from '../i18n';
import { detailsOpen, mapInset, sidebarOpen, sidebarPage } from '../state';
import { SearchField } from './search-field';
import { query } from './search-results';
import { onPanelKeyDown, Sidebar } from './sidebar';

export function WidePanel({ failed }: { failed: boolean }) {
  const details = detailsOpen.value;
  const open = sidebarOpen.value;
  const page = sidebarPage.value !== 'home' && query.value.trim() === '';
  const full = details || (open && page);
  const panel = useRef<HTMLDivElement>(null);

  // The map counts its centre beside the panel while the panel is full height. The compact
  // panel covers only a corner.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    const update = () => {
      mapInset.value = { left: full ? el.offsetWidth : 0, bottom: 0 };
    };
    update();
    if (!full) return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [full]);
  // Escape from the search field as from the panel. A listener, as the element is no control.
  useEffect(() => {
    const el = panel.current;
    el?.addEventListener('keydown', onPanelKeyDown);
    return () => {
      el?.removeEventListener('keydown', onPanelKeyDown);
      mapInset.value = { left: 0, bottom: 0 };
    };
  }, []);

  const state = full ? 'full' : open ? 'compact' : 'collapsed';
  return (
    <div ref={panel} class={`wide-panel ${state}`}>
      <div class="panel-search">
        {/* The heading on home names the app for screen readers. */}
        {state !== 'collapsed' && (
          <p class="app-name" aria-hidden="true">
            Leikkipuistokartta
          </p>
        )}
        {/* The chevron and ☰ only while the panel shows home or nothing. */}
        <SearchField toggle={!full} />
        {failed && <p role="alert">{t('loadFailed')}</p>}
      </div>
      {details ? <Details failed={failed} /> : <Sidebar failed={failed} />}
    </div>
  );
}
