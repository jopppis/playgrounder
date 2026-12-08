import { effect } from '@preact/signals';
import {
  addProtocol,
  GeolocateControl,
  MapLibreMap,
  NavigationControl,
  setWorkerUrl,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre finds its worker next to its own file, which a bundle breaks. This bundles the
// worker as a module and gives MapLibre its URL.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { Protocol } from 'pmtiles';
import { useEffect, useRef } from 'preact/hooks';
import { formatHash, MAX_ZOOM, MIN_ZOOM, parseHash } from '../hash';
import { lang, maplibreLocale } from '../i18n';
import type { Manifest } from '../manifest';
import { base, selectedId } from '../state';
import { baseVisibility, buildStyle } from './style';

setWorkerUrl(workerUrl);
addProtocol('pmtiles', new Protocol().tile);

/** Finland and Åland, shown when the URL names no view. */
const FINLAND: [number, number, number, number] = [19.1, 59.7, 31.6, 70.1];

/** How far in the map goes on the user's location. */
const LOCATE_ZOOM = 14;

export function MapView({ manifest }: { manifest: Manifest }) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!container.current) return;
    const initial = parseHash(location.hash);
    selectedId.value = initial.playground;
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    const map = new MapLibreMap({
      container: container.current,
      style: buildStyle(manifest.basemap, {
        theme: dark ? 'dark' : 'light',
        lang,
        origin: location.origin,
        base: base.peek(),
      }),
      ...(initial.view
        ? { center: [initial.view.lon, initial.view.lat], zoom: initial.view.zoom }
        : { bounds: FINLAND }),
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      // North stays up: no rotating or tilting.
      dragRotate: false,
      touchPitch: false,
      maxPitch: 0,
      locale: maplibreLocale(),
    });
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    map.addControl(new NavigationControl({ showCompass: false }), 'bottom-right');
    const geolocate = new GeolocateControl({
      positionOptions: { enableHighAccuracy: true },
      trackUserLocation: true,
      fitBoundsOptions: { maxZoom: LOCATE_ZOOM },
    });
    map.addControl(geolocate, 'bottom-right');

    let removed = false;
    if (!initial.view && initial.playground === undefined) {
      locateIfAllowed(map, geolocate, () => removed);
    }
    const stopHash = syncHash(map);
    const stopBase = syncBase(map);
    return () => {
      removed = true;
      stopHash();
      stopBase();
      map.remove();
    };
  }, [manifest]);

  return <div ref={container} class="map" />;
}

/**
 * Keeps the URL hash and the map in step: the view and selectedId go into the hash, and a
 * hash the user changes moves the map.
 */
function syncHash(map: MapLibreMap): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Mobile Safari refuses more than 100 history changes in 30 seconds, so wait for a pause.
  const write = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const { lat, lng } = map.getCenter();
      const hash = formatHash({
        view: { zoom: map.getZoom(), lat, lon: lng },
        playground: selectedId.peek(),
      });
      if (hash !== location.hash) {
        history.replaceState(history.state, '', hash || location.pathname + location.search);
      }
    }, 300);
  };
  const read = () => {
    const { view, playground } = parseHash(location.hash);
    if (view) map.jumpTo({ center: [view.lon, view.lat], zoom: view.zoom });
    selectedId.value = playground;
  };

  map.on('moveend', write);
  addEventListener('hashchange', read);
  const stopEffect = effect(() => {
    selectedId.value;
    write();
  });
  return () => {
    clearTimeout(timer);
    map.off('moveend', write);
    removeEventListener('hashchange', read);
    stopEffect();
  };
}

/** Shows the layers of the chosen base map. */
function syncBase(map: MapLibreMap): () => void {
  let stopEffect: (() => void) | undefined;
  // The style is built with the base map chosen when the map starts. Later choices change
  // layers, which MapLibre allows once the style has loaded.
  map.once('style.load', () => {
    stopEffect = effect(() => {
      const current = base.value;
      for (const layer of map.getStyle().layers) {
        const visibility = baseVisibility(layer, current);
        if (visibility) map.setLayoutProperty(layer.id, 'visibility', visibility);
      }
    });
  });
  return () => stopEffect?.();
}

/**
 * Goes to the user's location when the browser already allows it. It never asks for
 * permission: asking before the user has done anything is bad practice, so only the
 * location button asks.
 */
async function locateIfAllowed(
  map: MapLibreMap,
  geolocate: GeolocateControl,
  isRemoved: () => boolean,
): Promise<void> {
  // The control is ready once the map has loaded.
  const loaded = map.once('load');
  const permission = await navigator.permissions
    ?.query({ name: 'geolocation' })
    .catch(() => undefined);
  if (permission?.state !== 'granted') return;
  await loaded;
  if (!isRemoved()) geolocate.trigger();
}
