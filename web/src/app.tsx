import { useEffect, useState } from 'preact/hooks';
import { loadManifest, type Manifest } from './manifest';
import { MapView } from './map/map-view';

export function App() {
  const [manifest, setManifest] = useState<Manifest>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    loadManifest().then(setManifest, (error: unknown) => {
      console.error(error);
      setFailed(true);
    });
  }, []);

  return (
    <main>
      <h1 class="visually-hidden">Leikkipuistokartta</h1>
      {manifest && <MapView manifest={manifest} />}
      {failed && <p role="alert">Kartan tietoja ei saatu ladattua. Yritä myöhemmin uudelleen.</p>}
    </main>
  );
}
