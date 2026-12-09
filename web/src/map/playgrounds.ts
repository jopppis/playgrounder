// The playgrounds on the map: clusters, single playgrounds and the open one (plan decision 1).
//
// MapLibre clusters the playgrounds in its worker. Visits live only in the browser, so the
// app marks each feature visited before handing the data over, and the clusters count them.
// The open playground has a source of its own, so it shows even inside a cluster.

import { effect, untracked } from '@preact/signals';
import type { FeatureCollection, Point } from 'geojson';
import type {
  ExpressionSpecification,
  GeoJSONSource,
  LayerSpecification,
  MapLibreMap,
  MapMouseEvent,
} from 'maplibre-gl';
import type { Playground } from '../data';
import {
  placing,
  playgrounds,
  playgroundsById,
  selected,
  selectedId,
  shown,
  visitedIds,
} from '../state';
import type { Theme } from './style';

const SOURCE = 'playgrounds';
const SELECTED_SOURCE = 'playgrounds-selected';

/**
 * The last zoom with clusters. From the next one, every playground shows on its own, as from
 * Leaflet's zoom 13 in 0.x.
 */
export const CLUSTER_MAX_ZOOM = 11;
/** How far in the map goes to show a playground. */
export const PLAYGROUND_ZOOM = 15;
/** How far from a tap, in pixels, a playground still counts as tapped. */
const TAP_TOLERANCE = 12;
/** How close to the map's edge, in pixels, the open playground may be before the map moves. */
const EDGE = 40;

// Until the palette (plan step 26): the blue and yellow of 0.x.
const ACCENT = '#4a90e2';
const CLUSTER = '#fec601';
const ON_CLUSTER = '#1a1a1a';

// Playground data is partly from OpenStreetMap. On the vector map, MapLibre leaves this out
// because the base map's attribution contains it. On the aerial imagery it shows.
const ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

const EMPTY: FeatureCollection<Point> = { type: 'FeatureCollection', features: [] };

const CLUSTERS = 'playground-clusters';
const CLUSTER_COUNTS = 'playground-cluster-counts';
const POINTS = 'playground-points';
const SELECTED_HALO = 'playground-selected-halo';
const SELECTED = 'playground-selected';
/** Layers that open a playground or a cluster when tapped. */
const TAPPABLE = [SELECTED, POINTS, CLUSTERS];

/** The features MapLibre gets: only what the map draws, with each playground's visited state. */
export function toSourceData(
  features: readonly Playground[],
  visited: ReadonlySet<number>,
): FeatureCollection<Point, { visited: boolean }> {
  return {
    type: 'FeatureCollection',
    features: features.map((p) => ({
      type: 'Feature',
      id: p.id,
      geometry: p.geometry,
      properties: { visited: visited.has(p.id) },
    })),
  };
}

/**
 * The layers, bottom to top. Visited and unvisited playgrounds differ by fill: unvisited ones
 * are filled, visited ones are rings. Cluster counts need the base map's glyphs.
 */
export function playgroundLayers(theme: Theme, counts: boolean): LayerSpecification[] {
  // The map's own background shows through a ring, and the open playground has a contrasting halo.
  const ground = theme === 'dark' ? '#121212' : '#ffffff';
  const contrast = theme === 'dark' ? '#ffffff' : '#1a1a1a';
  const visited: ExpressionSpecification = ['to-boolean', ['get', 'visited']];
  const allVisited: ExpressionSpecification = [
    '==',
    ['to-number', ['get', 'visited']],
    ['to-number', ['get', 'point_count']],
  ];
  const pointPaint = (radius: number) => ({
    'circle-radius': radius,
    'circle-color': ['case', visited, ground, ACCENT] as ExpressionSpecification,
    'circle-stroke-width': ['case', visited, 3, 2] as ExpressionSpecification,
    'circle-stroke-color': ['case', visited, ACCENT, ground] as ExpressionSpecification,
  });

  const layers: LayerSpecification[] = [
    {
      id: CLUSTERS,
      type: 'circle',
      source: SOURCE,
      filter: ['has', 'point_count'],
      paint: {
        'circle-radius': ['step', ['get', 'point_count'], 13, 10, 16, 100, 20],
        'circle-color': ['case', allVisited, ground, CLUSTER],
        'circle-stroke-width': ['case', allVisited, 3, 2],
        'circle-stroke-color': ['case', allVisited, CLUSTER, ground],
      },
    },
  ];
  if (counts) {
    layers.push({
      id: CLUSTER_COUNTS,
      type: 'symbol',
      source: SOURCE,
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        'text-font': ['Noto Sans Medium'],
        'text-size': 12,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: { 'text-color': ['case', allVisited, contrast, ON_CLUSTER] },
    });
  }
  layers.push(
    {
      id: POINTS,
      type: 'circle',
      source: SOURCE,
      filter: ['!', ['has', 'point_count']],
      paint: pointPaint(6),
    },
    {
      id: SELECTED_HALO,
      type: 'circle',
      source: SELECTED_SOURCE,
      paint: { 'circle-radius': 13, 'circle-color': contrast },
    },
    { id: SELECTED, type: 'circle', source: SELECTED_SOURCE, paint: pointPaint(8) },
  );
  return layers;
}

/**
 * Adds the playgrounds to a map whose style has loaded, and keeps them up to date with the
 * app state. Returns a function that stops the updates.
 */
export function bindPlaygrounds(map: MapLibreMap, theme: Theme): () => void {
  map.addSource(SOURCE, {
    type: 'geojson',
    data: EMPTY,
    cluster: true,
    clusterMaxZoom: CLUSTER_MAX_ZOOM,
    clusterRadius: 60,
    // Each cluster's number of visited playgrounds.
    clusterProperties: { visited: ['+', ['case', ['to-boolean', ['get', 'visited']], 1, 0]] },
    attribution: ATTRIBUTION,
  });
  map.addSource(SELECTED_SOURCE, { type: 'geojson', data: EMPTY });
  for (const layer of playgroundLayers(theme, Boolean(map.getStyle().glyphs))) {
    map.addLayer(layer);
  }
  const source = map.getSource<GeoJSONSource>(SOURCE);
  const selectedSource = map.getSource<GeoJSONSource>(SELECTED_SOURCE);

  // The playgrounds that pass the filters. The open one shows even when they hide it.
  const stopData = effect(() => {
    void source?.setData(toSourceData(shown.value, visitedIds.value));
  });
  const stopSelected = effect(() => {
    const playground = selected.value;
    void selectedSource?.setData(playground ? toSourceData([playground], visitedIds.value) : EMPTY);
  });

  const onClick = (event: MapMouseEvent) => {
    // While placing a playground, a tap brings that spot under the pin.
    if (placing.peek()) {
      map.easeTo({ center: event.lngLat });
      return;
    }
    const { x, y } = event.point;
    const hits = map.queryRenderedFeatures(
      [
        [x - TAP_TOLERANCE, y - TAP_TOLERANCE],
        [x + TAP_TOLERANCE, y + TAP_TOLERANCE],
      ],
      { layers: TAPPABLE },
    );
    // The nearest one, not the topmost.
    let nearest: (typeof hits)[number] | undefined;
    let nearestDistance = Infinity;
    for (const hit of hits) {
      const distance = map
        .project((hit.geometry as Point).coordinates as [number, number])
        .dist(event.point);
      if (distance < nearestDistance) [nearest, nearestDistance] = [hit, distance];
    }
    if (!nearest) {
      selectedId.value = undefined;
    } else if (nearest.layer.id === CLUSTERS) {
      const center = (nearest.geometry as Point).coordinates as [number, number];
      void source
        ?.getClusterExpansionZoom(nearest.properties.cluster_id as number)
        .then((zoom) => map.easeTo({ center, zoom }));
    } else {
      selectedId.value = Number(nearest.id);
    }
  };
  const subscriptions = [
    map.on('click', onClick),
    map.on('mouseenter', TAPPABLE, () => {
      map.getCanvas().style.cursor = 'pointer';
    }),
    map.on('mouseleave', TAPPABLE, () => {
      map.getCanvas().style.cursor = '';
    }),
  ];

  const stopInView = keepSelectedInView(map);

  return () => {
    stopData();
    stopSelected();
    stopInView();
    for (const subscription of subscriptions) subscription.unsubscribe();
  };
}

/**
 * Keeps the open playground in view: when it opens off the map's edge, and when the map gets
 * smaller over it, such as when the details panel opens or grows. A playground the user has
 * moved off the map stays off it, and so does one the user is moving under the pin.
 */
function keepSelectedInView(map: MapLibreMap): () => void {
  const container = map.getContainer();
  let before = container.getBoundingClientRect();
  const onResize = () => {
    const after = container.getBoundingClientRect();
    const was = before;
    before = after;
    const playground = selected.peek();
    if (!playground || placing.peek()) return;
    // Where the playground is on the screen. Once the user has touched the map, it keeps its
    // content still as it resizes (src/map/map-view.tsx), so this is where it was before.
    // Until then the map keeps its centre, and this is close to it.
    const { x, y } = map.project(playground.geometry.coordinates);
    const [left, top] = [after.left + x, after.top + y];
    if (left >= was.left && left <= was.right && top >= was.top && top <= was.bottom) {
      reveal(map, playground);
    }
  };
  map.on('resize', onResize);
  const stopEffect = effect(() => {
    const playground = selected.value;
    if (playground && !placing.peek()) untracked(() => reveal(map, playground));
  });
  return () => {
    map.off('resize', onResize);
    stopEffect();
  };
}

/** Centres the map on a playground that is off it or close to its edge. */
function reveal(map: MapLibreMap, playground: Playground): void {
  const { x, y } = map.project(playground.geometry.coordinates);
  // The canvas has the size the map works with. The container may already have a new size,
  // which the map takes up a moment later, with a resize event.
  const { clientWidth: width, clientHeight: height } = map.getCanvas();
  if (x < EDGE || y < EDGE || x > width - EDGE || y > height - EDGE) {
    map.easeTo({ center: playground.geometry.coordinates });
  }
}

/**
 * The box around a municipality's playgrounds, [west, south, east, north], or undefined when it
 * has none.
 */
export function playgroundBounds(
  features: readonly Playground[],
  municipality: string,
): [number, number, number, number] | undefined {
  let bounds: [number, number, number, number] | undefined;
  for (const p of features) {
    if (p.properties.municipality !== municipality) continue;
    const [lon, lat] = p.geometry.coordinates;
    bounds = bounds
      ? [
          Math.min(bounds[0], lon),
          Math.min(bounds[1], lat),
          Math.max(bounds[2], lon),
          Math.max(bounds[3], lat),
        ]
      : [lon, lat, lon, lat];
  }
  return bounds;
}

/**
 * Fits the map to a municipality's playgrounds, which may cover much less than the
 * municipality. A single playground shows as close as an opened one.
 */
export function showMunicipality(map: MapLibreMap, municipality: string): void {
  const bounds = playgroundBounds(playgrounds.peek()?.features ?? [], municipality);
  if (bounds) {
    map.fitBounds(bounds, { padding: EDGE, maxZoom: PLAYGROUND_ZOOM, animate: false });
  }
}

/** Moves the map to a playground, if it is in the data. */
export function showPlayground(map: MapLibreMap, id: number): void {
  const playground = playgroundsById.peek().get(id);
  if (!playground) return;
  map.jumpTo({
    center: playground.geometry.coordinates,
    zoom: Math.max(map.getZoom(), PLAYGROUND_ZOOM),
  });
}
