import { effect, untracked } from '@preact/signals';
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
import { formatHash, type HashState, MAX_ZOOM, MIN_ZOOM, parseHash } from '../hash';
import { lang, maplibreLocale } from '../i18n';
import type { Manifest } from '../manifest';
import { base, playgrounds, selectedId } from '../state';
import { bindPlaygrounds, showPlayground } from './playgrounds';
import { baseVisibility, buildStyle, type Theme } from './style';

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
    const theme: Theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    const map = new MapLibreMap({
      container: container.current,
      style: buildStyle(manifest.basemap, {
        theme,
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
    const stops = [syncHash(map, initial)];
    // With neither a view nor a playground in the URL, the map goes to the user's location.
    if (initial.view === undefined && initial.playground === undefined) {
      locateIfAllowed(map, geolocate, () => removed);
    }
    // Layers can change once the style has loaded.
    map.once('style.load', () => {
      if (!removed) stops.push(syncBase(map), bindPlaygrounds(map, theme));
    });
    return () => {
      removed = true;
      for (const stop of stops) stop();
      map.remove();
    };
  }, [manifest]);

  return <div ref={container} class="map" />;
}

/**
 * Keeps the URL hash and the map in step: the view and selectedId go into the hash, and a
 * hash the user changes moves the map. A playground in the hash without a view moves the map
 * to it once the playgrounds have loaded.
 */
function syncHash(map: MapLibreMap, start: HashState): () => void {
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
  // A newer playground to go to replaces one still waiting for the data.
  let cancelGoTo = () => {};
  const goTo = (id: number) => {
    cancelGoTo();
    cancelGoTo = afterPlaygroundsLoad(() => showPlayground(map, id));
  };
  const read = () => {
    const { view, playground } = parseHash(location.hash);
    cancelGoTo();
    if (view) map.jumpTo({ center: [view.lon, view.lat], zoom: view.zoom });
    else if (playground !== undefined) goTo(playground);
    selectedId.value = playground;
  };

  map.on('moveend', write);
  addEventListener('hashchange', read);
  const stopEffect = effect(() => {
    selectedId.value;
    write();
  });
  if (!start.view && start.playground !== undefined) goTo(start.playground);
  return () => {
    clearTimeout(timer);
    cancelGoTo();
    map.off('moveend', write);
    removeEventListener('hashchange', read);
    stopEffect();
  };
}

/** Shows the layers of the chosen base map. The style must have loaded. */
function syncBase(map: MapLibreMap): () => void {
  return effect(() => {
    const current = base.value;
    for (const layer of map.getStyle().layers) {
      const visibility = baseVisibility(layer, current);
      if (visibility) map.setLayoutProperty(layer.id, 'visibility', visibility);
    }
  });
}

/** Calls fn once the playgrounds have loaded. Returns a function that cancels it. */
function afterPlaygroundsLoad(fn: () => void): () => void {
  let done = false;
  return effect(() => {
    if (done || !playgrounds.value) return;
    done = true;
    untracked(fn);
  });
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
