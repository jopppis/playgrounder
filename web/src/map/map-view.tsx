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
import { formatHash, type HashState, MAX_ZOOM, MIN_ZOOM, parseHash, type View } from '../hash';
import { lang, maplibreLocale } from '../i18n';
import type { Manifest } from '../manifest';
import {
  base,
  mapInset,
  mapTarget,
  mapView,
  placing,
  playgrounds,
  selected,
  selectedId,
} from '../state';
import { saveSetting } from '../store/local';
import { bindPlaygrounds, reveal, showMunicipality, showPlayground } from './playgrounds';
import { baseVisibility, buildStyle, systemTheme } from './style';

setWorkerUrl(workerUrl);
addProtocol('pmtiles', new Protocol().tile);

/** Finland and Åland, shown when the URL names no view. */
const FINLAND: [number, number, number, number] = [19.1, 59.7, 31.6, 70.1];

/** How far in the map goes on the user's location. */
const LOCATE_ZOOM = 14;

/** How far in the map goes to move a playground. */
const MOVE_ZOOM = 17;

export interface MapViewProps {
  manifest: Manifest;
  /** Where the map was last time, for a start without a view in the URL. */
  savedView?: View;
}

export function MapView({ manifest, savedView }: MapViewProps) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!container.current) return;
    const initial = parseHash(location.hash);
    selectedId.value = initial.playground;
    const start = initial.view ?? savedView;
    const theme = systemTheme();
    const map = new MapLibreMap({
      container: container.current,
      style: buildStyle(manifest.basemap, {
        theme,
        lang: lang.peek(),
        origin: location.origin,
        base: base.peek(),
      }),
      ...(start ? { center: [start.lon, start.lat], zoom: start.zoom } : { bounds: FINLAND }),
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
    const stops = [
      keepContentOnResize(map),
      syncHash(map, initial),
      followView(map),
      goToTargets(map),
      startMoves(map),
      followInset(map),
    ];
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
  }, [manifest, savedView]);

  return <div ref={container} class="map" />;
}

/**
 * Keeps the URL hash and the map in step: the view and selectedId go into the hash, and a
 * hash the user changes moves the map. A playground in the hash without a view moves the map
 * to it once the playgrounds have loaded. The view is saved for the next start too.
 */
function syncHash(map: MapLibreMap, start: HashState): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const currentView = (): View => {
    const { lat, lng } = map.getCenter();
    return { zoom: map.getZoom(), lat, lon: lng };
  };
  // The last view saved, rounded as in the hash. The view the map starts at is saved only when
  // it came from the URL. A saved view needn't be saved again, and Finland, shown when the
  // database answered too late, mustn't replace it.
  let savedView = start.view ? '' : formatHash({ view: currentView() });
  // Mobile Safari refuses more than 100 history changes in 30 seconds, so wait for a pause.
  const write = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const view = currentView();
      const hash = formatHash({ view, playground: selectedId.peek() });
      if (hash !== location.hash) {
        history.replaceState(history.state, '', hash || location.pathname + location.search);
      }
      // A hash the user changes moves the map without changing the hash, so compare views.
      const rounded = formatHash({ view });
      if (rounded !== savedView) {
        savedView = rounded;
        void saveSetting('view', view);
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
    // A view the map already shows, as after Back between the sidebar's pages, stays put.
    if (view && formatHash({ view }) !== formatHash({ view: currentView() })) {
      map.jumpTo({ center: [view.lon, view.lat], zoom: view.zoom });
    } else if (playground !== undefined) goTo(playground);
    // Another playground stops placing one.
    if (playground !== selectedId.peek()) placing.value = undefined;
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

/**
 * Keeps the map's content where it is on the screen when one side of the map moves, such as
 * when the details panel opens beside or below it. MapLibre keeps the centre instead, which
 * would shift everything by half the panel. When both the width and the height change, such
 * as when a phone turns, the centre stays.
 *
 * Until the user first touches the map, the map keeps its centre on every resize. A link to a
 * playground opens its panel as the map starts, before the user has seen the map, and the
 * playground, or the view in the link, belongs in the centre of the space the panel leaves.
 *
 * While the user places a playground, the centre stays too: it is where the pin is.
 */
function keepContentOnResize(map: MapLibreMap): () => void {
  const container = map.getContainer();
  let before = container.getBoundingClientRect();
  let touched = false;
  const touch = () => {
    touched = true;
  };
  const onResize = () => {
    const after = container.getBoundingClientRect();
    const oneSide = (after.width === before.width) !== (after.height === before.height);
    // How far the map's centre moved on the screen.
    const dx = after.left + after.width / 2 - (before.left + before.width / 2);
    const dy = after.top + after.height / 2 - (before.top + before.height / 2);
    before = after;
    if (touched && oneSide && (dx || dy) && !placing.peek()) {
      map.jumpTo({ center: map.unproject([after.width / 2 + dx, after.height / 2 + dy]) });
    }
  };
  // Before the playground layer's listener, which relies on this one having run.
  map.on('resize', onResize);
  // A tap, drag, scroll or key on the map or its controls.
  const inputs = ['pointerdown', 'wheel', 'keydown'] as const;
  for (const type of inputs) container.addEventListener(type, touch, { passive: true });
  return () => {
    map.off('resize', onResize);
    for (const type of inputs) container.removeEventListener(type, touch);
  };
}

/**
 * Sets the map's padding to the part of it that the panel covers, up to half the map, so that
 * the map counts its centre in the part that shows: the open playground, the location button
 * and a municipality's playgrounds go there, and the URL holds that centre.
 *
 * Once the user has touched the map, its content stays where it is on the screen, and only the
 * point that counts as the centre moves. MapLibre would otherwise keep the centre and shift
 * everything by half the panel. Until then the centre stays: a link opens with its place in the
 * part that shows. While the user places a playground, the centre stays too: it is where the
 * pin is.
 */
function followInset(map: MapLibreMap): () => void {
  const container = map.getContainer();
  let touched = false;
  const touch = () => {
    touched = true;
  };
  const inputs = ['pointerdown', 'wheel', 'keydown'] as const;
  for (const type of inputs) container.addEventListener(type, touch, { passive: true });
  const stop = effect(() => {
    const inset = mapInset.value;
    untracked(() => {
      const { clientWidth: width, clientHeight: height } = container;
      const left = Math.round(Math.min(inset.left, width / 2));
      const bottom = Math.round(Math.min(inset.bottom, height / 2));
      const before = map.getPadding();
      if (left === before.left && bottom === before.bottom) return;
      const keep = !touched || placing.peek();
      const center = keep
        ? map.getCenter()
        : map.unproject([left + (width - left) / 2, (height - bottom) / 2]);
      map.jumpTo({ center, padding: { top: 0, right: 0, bottom, left } });
      // The pin's tip is at the centre (src/styles.css).
      const root = document.documentElement.style;
      root.setProperty('--map-pad-left', `${left}px`);
      root.setProperty('--map-pad-bottom', `${bottom}px`);
      const playground = selected.peek();
      if (playground && !placing.peek()) reveal(map, playground);
    });
  });
  return () => {
    stop();
    for (const type of inputs) container.removeEventListener(type, touch);
  };
}

/** Keeps mapView up to date for the sidebar. */
function followView(map: MapLibreMap): () => void {
  const update = () => {
    const { lat, lng } = map.getCenter();
    mapView.value = { zoom: map.getZoom(), lat, lon: lng };
  };
  update();
  map.on('moveend', update);
  return () => map.off('moveend', update);
}

/**
 * Moves the map where the sidebar asks: to a playground, which then opens, or to a
 * municipality's playgrounds.
 */
function goToTargets(map: MapLibreMap): () => void {
  return effect(() => {
    const target = mapTarget.value;
    if (!target) return;
    untracked(() => {
      mapTarget.value = undefined;
      if ('municipality' in target) {
        showMunicipality(map, target.municipality);
      } else {
        showPlayground(map, target.playground);
        selectedId.value = target.playground;
      }
    });
  });
}

/** Puts the open playground under the pin when the user starts to move it. */
function startMoves(map: MapLibreMap): () => void {
  return effect(() => {
    if (placing.value !== 'move') return;
    untracked(() => {
      const playground = selected.value;
      if (!playground) return;
      const zoom = Math.max(map.getZoom(), MOVE_ZOOM);
      map.jumpTo({ center: playground.geometry.coordinates, zoom });
    });
  });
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
