// A split button that shows the playground in another map app. Its main part opens the app it
// names, and its chevron opens a list of the device's map apps. Choosing one opens it and
// makes it the button's app from then on. The list opens upward on a phone, where the panel is
// at the bottom of the screen, and downward on a wide screen.
//
// The list is a popover, in the top layer, so that the panel's scrolling doesn't cut it off. It
// is placed beside the button as it opens, and closes when anything else scrolls.

import { Check, ChevronDown, ChevronUp, ExternalLink } from 'lucide';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { t } from '../i18n';
import { Icon } from '../icon';
import { mapApp, wide } from '../state';
import { saveSetting } from '../store/local';
import { chosenMapApp, type MapApp, mapAppLink, mapApps } from './map-links';

type Point = [lon: number, lat: number];

/** A geo: link hands over to an app, so it needs no tab of its own. */
function target(app: MapApp) {
  return app === 'geo' ? {} : { target: '_blank', rel: 'noreferrer' };
}

export function MapAppButton({ name, point }: { name: string | undefined; point: Point }) {
  const apps = mapApps(navigator.userAgent);
  const current = chosenMapApp(mapApp.value, apps);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();

  useEffect(() => {
    const el = list.current;
    if (!open || !el || !root.current) return;
    const { top, bottom, right } = root.current.getBoundingClientRect();
    const gap = 4;
    el.style.right = `${document.documentElement.clientWidth - right}px`;
    el.style.top = wide.peek() ? `${bottom + gap}px` : 'auto';
    el.style.bottom = wide.peek() ? 'auto' : `${innerHeight - top + gap}px`;
    el.showPopover();
    // Before the panel's own Escape, which would close the playground.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      toggle.current?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onMove = (event: Event) => {
      if (!el.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('scroll', onMove, true);
    addEventListener('resize', onMove);
    return () => {
      el.hidePopover();
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('scroll', onMove, true);
      removeEventListener('resize', onMove);
    };
  }, [open]);

  const choose = (app: MapApp) => {
    mapApp.value = app;
    void saveSetting('mapApp', app);
    setOpen(false);
  };

  return (
    <div
      ref={root}
      class="map-app-button"
      // Tab out of the list closes it.
      onFocusOut={(event) => {
        // Safari doesn't focus what is clicked, so the focus may go to nothing, which isn't
        // leaving.
        const to = event.relatedTarget as Node | null;
        if (to && !root.current?.contains(to)) setOpen(false);
      }}
    >
      <a class="map-app-main" href={mapAppLink(current, name, point)} {...target(current)}>
        <Icon icon={ExternalLink} size={18} />
        {t(`showIn.${current}`)}
      </a>
      <button
        ref={toggle}
        type="button"
        class="map-app-more"
        aria-label={t('chooseMapApp')}
        title={t('chooseMapApp')}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
      >
        <Icon icon={open ? ChevronUp : ChevronDown} size={20} />
      </button>
      <ul ref={list} id={listId} class="map-apps" popover="manual">
        {apps.map((app) => (
          <li key={app}>
            <a
              href={mapAppLink(app, name, point)}
              aria-current={app === current ? 'true' : undefined}
              onClick={() => choose(app)}
              {...target(app)}
            >
              <span>{t(`mapApp.${app}`)}</span>
              {app === current && <Icon icon={Check} size={18} />}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
