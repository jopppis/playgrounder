import { addProtocol, MapLibreMap, setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre finds its worker next to its own file, which a bundle breaks. This bundles the
// worker as a module and gives MapLibre its URL.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { Protocol } from 'pmtiles';
import { useEffect, useRef } from 'preact/hooks';
import type { Manifest } from '../manifest';
import { buildStyle } from './style';

setWorkerUrl(workerUrl);
addProtocol('pmtiles', new Protocol().tile);

/** Finland and Åland, shown when the URL names no view. */
const FINLAND: [number, number, number, number] = [19.1, 59.7, 31.6, 70.1];

export function MapView({ manifest }: { manifest: Manifest }) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!container.current) return;
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    const map = new MapLibreMap({
      container: container.current,
      style: buildStyle(manifest.basemap, {
        theme: dark ? 'dark' : 'light',
        lang: 'fi',
        origin: location.origin,
      }),
      bounds: FINLAND,
      // The view in the URL, such as #14/60.17/24.94 (zoom, latitude, longitude).
      hash: true,
    });
    return () => map.remove();
  }, [manifest]);

  return <div ref={container} class="map" />;
}
