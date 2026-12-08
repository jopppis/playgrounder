import { useEffect, useState } from 'preact/hooks';
import { t } from './i18n';
import { loadManifest, type Manifest } from './manifest';
import { BaseSwitcher } from './map/base-switcher';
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
      {manifest && <BaseSwitcher />}
      {failed && <p role="alert">{t('loadFailed')}</p>}
    </main>
  );
}
