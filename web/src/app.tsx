import { useEffect, useState } from 'preact/hooks';
import { loadPlaygrounds } from './data';
import { Details } from './details/details';
import type { View } from './hash';
import { loadManifest, type Manifest } from './manifest';
import { BaseSwitcher } from './map/base-switcher';
import { MapView } from './map/map-view';
import { Sidebar } from './sidebar';
import { base, playgrounds } from './state';
import type { Settings } from './store/db';
import { loadLocal } from './store/local';

/** How long the map waits for the saved settings before it starts without them. */
const SETTINGS_WAIT_MS = 1000;

export function App() {
  const [start, setStart] = useState<{ manifest: Manifest; view?: View }>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    // The visits load into the app state whenever the database answers.
    const settings = Promise.race([
      loadLocal(),
      new Promise<Settings>((resolve) => setTimeout(() => resolve({}), SETTINGS_WAIT_MS)),
    ]);
    Promise.all([loadManifest(), settings])
      .then(async ([manifest, saved]) => {
        if (saved.base) base.value = saved.base;
        // The map starts while the playgrounds load.
        setStart({ manifest, view: saved.view });
        if (manifest.playgrounds) {
          playgrounds.value = await loadPlaygrounds(manifest.playgrounds.url);
        }
      })
      .catch((error: unknown) => {
        console.error(error);
        setFailed(true);
      });
  }, []);

  // The details panel takes its space from the map: beside it on a wide screen, below it on
  // a phone.
  return (
    <main>
      <div class="map-area">
        <Sidebar failed={failed} />
        {start && <MapView manifest={start.manifest} savedView={start.view} />}
        {start && <BaseSwitcher />}
      </div>
      <Details failed={failed} />
    </main>
  );
}
