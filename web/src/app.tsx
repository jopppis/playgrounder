import { untracked, useSignalEffect } from '@preact/signals';
import { MapPin } from 'lucide';
import { useEffect, useState } from 'preact/hooks';
import { loadPlaygrounds } from './data';
import { Details } from './details/details';
import type { View } from './hash';
import { isLang, lang, t } from './i18n';
import { Icon } from './icon';
import { loadManifest, type Manifest } from './manifest';
import { BaseSwitcher } from './map/base-switcher';
import { MapView } from './map/map-view';
import { setFilters } from './sidebar/filter-section';
import { dropEmptyMunicipality, readFilters } from './sidebar/filters';
import { installHintHidden } from './sidebar/install-hint';
import { restoreSidebar, trackSidebar } from './sidebar/navigation';
import { WidePanel } from './sidebar/panel';
import { Sidebar, SidebarButton } from './sidebar/sidebar';
import {
  base,
  edits,
  filters,
  mapApp,
  master,
  placing,
  sidebarCovers,
  sidebarOpen,
  wide,
} from './state';
import type { Settings } from './store/db';
import { dropSettledEdits, loadLocal, storage } from './store/local';

/** How long the map waits for the saved settings before it starts without them. */
const SETTINGS_WAIT_MS = 1000;

export function App() {
  // The UI shows once the settings are known, so that it starts in the chosen language.
  const [ready, setReady] = useState(false);
  const [start, setStart] = useState<{ manifest: Manifest; view?: View }>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    // The visits load into the app state whenever the database answers.
    const settings = Promise.race([
      loadLocal(),
      new Promise<Settings>((resolve) => setTimeout(() => resolve({}), SETTINGS_WAIT_MS)),
    ]).then((saved) => {
      if (isLang(saved.language)) lang.value = saved.language;
      if (saved.installHintHidden === true) installHintHidden.value = true;
      mapApp.value = saved.mapApp;
      // A reload keeps the panel as it was. A fresh start opens it beside the map, unless the
      // user collapsed it.
      if (!restoreSidebar() && saved.sidebarOpen !== false && wide.peek()) sidebarOpen.value = true;
      trackSidebar();
      setReady(true);
      return saved;
    });
    Promise.all([loadManifest(), settings])
      .then(async ([manifest, saved]) => {
        if (saved.base) base.value = saved.base;
        filters.value = readFilters(saved.filters);
        // The map starts while the playgrounds load.
        setStart({ manifest, view: saved.view });
        if (manifest.playgrounds) {
          const data = await loadPlaygrounds(manifest.playgrounds.url);
          // The filters list only municipalities with playgrounds, so a saved one whose
          // playgrounds are gone couldn't be turned off.
          const kept = dropEmptyMunicipality(filters.value, data.features);
          if (kept !== filters.value) setFilters(kept);
          master.value = data;
        }
      })
      .catch((error: unknown) => {
        console.error(error);
        setFailed(true);
      });
  }, []);

  // Edits the published playgrounds have caught up with go, once both have loaded.
  useSignalEffect(() => {
    if (master.value && edits.value.size > 0 && storage.value === 'ready') {
      untracked(dropSettledEdits);
    }
  });

  if (!ready) return null;

  // On a wide screen the map fills the window, and one panel at its top left holds the search,
  // home, a page or a playground. On a phone the details go below the map and the sidebar
  // covers it.
  const isWide = wide.value;
  return (
    <main>
      {/* Before the map, so that Tab reaches the search first. */}
      {isWide ? <WidePanel failed={failed} /> : <Sidebar failed={failed} />}
      <div class="map-area" inert={sidebarCovers.value}>
        {/* Before the map, so that Tab reaches its buttons first. It draws on top. */}
        <div class="map-top">
          {!isWide && (
            <div class="map-corner">
              <SidebarButton />
              {failed && <p role="alert">{t('loadFailed')}</p>}
            </div>
          )}
          {start && <BaseSwitcher />}
        </div>
        {/* A new map for another language: its labels and controls take the language as the
            map starts. It starts where the URL says the map is. */}
        {start && <MapView key={lang.value} manifest={start.manifest} savedView={start.view} />}
        {/* Its tip is at the map's centre, where a playground being placed goes. */}
        {placing.value && (
          <div class="pin">
            <Icon icon={MapPin} size={40} />
          </div>
        )}
      </div>
      {!isWide && <Details failed={failed} />}
    </main>
  );
}
