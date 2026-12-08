import { useEffect, useState } from 'preact/hooks';
import { loadPlaygrounds } from './data';
import { loadManifest, type Manifest } from './manifest';
import { BaseSwitcher } from './map/base-switcher';
import { MapView } from './map/map-view';
import { Sidebar } from './sidebar';
import { playgrounds } from './state';

export function App() {
  const [manifest, setManifest] = useState<Manifest>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    loadManifest()
      .then(async (loaded) => {
        // The map starts while the playgrounds load.
        setManifest(loaded);
        if (loaded.playgrounds) playgrounds.value = await loadPlaygrounds(loaded.playgrounds.url);
      })
      .catch((error: unknown) => {
        console.error(error);
        setFailed(true);
      });
  }, []);

  return (
    <main>
      <Sidebar failed={failed} />
      {manifest && <MapView manifest={manifest} />}
      {manifest && <BaseSwitcher />}
    </main>
  );
}
