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
  MapGeoJSONFeature,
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
import {
  addMarkers,
  badgeOffset,
  MARKER,
  MARKER_SIZE,
  VISITED_BADGE,
  VISITED_MARKER,
} from './markers';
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

// The Taivas palette (src/styles.css): unvisited playgrounds are the accent's sun yellow with an
// ink rider, and visited ones the brand's blue with a white rider and a green badge with a white
// check. A cluster is yellow with an ink count while none of its playgrounds are visited, and
// blue with a white one once some are, with the green badge once all are. The green is the hue
// between the blue and the yellow, and white on it is 4.9:1.
const BRAND = '#1468d7';
const ACCENT = '#fec601';
const VISITED = '#17823b';
const INK = '#0f2a4d';
const WHITE = '#ffffff';

// Playground data is partly from OpenStreetMap. On the vector map, MapLibre leaves this out
// because the base map's attribution contains it. On the aerial imagery it shows.
const ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

const EMPTY: FeatureCollection<Point> = { type: 'FeatureCollection', features: [] };

const CLUSTERS = 'playground-clusters';
const CLUSTER_BADGES = 'playground-cluster-badges';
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
 * The map's ground, the edge between the map and a marker or cluster, and the open playground's
 * halo. Yellow is light, so on the light map the edge is ink. On the dark map it is the ground.
 */
function themeColours(theme: Theme) {
  return theme === 'dark'
    ? { ground: '#121212', edge: '#121212', contrast: WHITE }
    : { ground: WHITE, edge: INK, contrast: '#1a1a1a' };
}

/** How big a marker is at a zoom: smaller where the map shows many. */
const MARKER_SCALE: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 12, 0.8, 15, 1];
/** The open playground's marker, larger. */
const SELECTED_SCALE = 1.35;

/**
 * The layers, bottom to top. A single playground is a marker (src/map/markers.ts): a disc with
 * the spring rider, yellow, or blue with a green check badge once visited. A cluster is a disc
 * with its count: yellow, or blue once some of its playgrounds are visited, with the green check
 * badge once all are. Counts need the base map's glyphs.
 */
export function playgroundLayers(theme: Theme, counts: boolean): LayerSpecification[] {
  const { edge, contrast } = themeColours(theme);
  const visited: ExpressionSpecification = ['to-boolean', ['get', 'visited']];
  const allVisited: ExpressionSpecification = [
    '==',
    ['to-number', ['get', 'visited']],
    ['to-number', ['get', 'point_count']],
  ];
  const noneVisited: ExpressionSpecification = ['==', ['to-number', ['get', 'visited']], 0];
  const marker = (size: number | ExpressionSpecification) => ({
    'icon-image': ['case', visited, VISITED_MARKER, MARKER] as ExpressionSpecification,
    'icon-size': size,
    'icon-allow-overlap': true,
    'icon-ignore-placement': true,
  });

  // A cluster's radius by its number of playgrounds: larger from 10 and from 100. MapLibre draws
  // the edge outside the radius.
  const bySize = (small: unknown, medium: unknown, large: unknown) =>
    ['step', ['get', 'point_count'], small, 10, medium, 100, large] as ExpressionSpecification;
  const radii = [17, 20, 24] as const;
  const clusterEdge = 2;
  const [badgeSmall, badgeMedium, badgeLarge] = radii.map((radius) => [
    'literal',
    badgeOffset(radius + clusterEdge),
  ]);

  const layers: LayerSpecification[] = [
    {
      id: CLUSTERS,
      type: 'circle',
      source: SOURCE,
      filter: ['has', 'point_count'],
      paint: {
        'circle-radius': bySize(...radii),
        'circle-color': ['case', noneVisited, ACCENT, BRAND],
        'circle-stroke-width': clusterEdge,
        'circle-stroke-color': edge,
      },
    },
    {
      id: CLUSTER_BADGES,
      type: 'symbol',
      source: SOURCE,
      filter: ['all', ['has', 'point_count'], allVisited],
      layout: {
        'icon-image': VISITED_BADGE,
        'icon-offset': bySize(badgeSmall, badgeMedium, badgeLarge),
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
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
        'text-size': 14,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: { 'text-color': ['case', noneVisited, INK, WHITE] },
    });
  }
  layers.push(
    {
      id: POINTS,
      type: 'symbol',
      source: SOURCE,
      filter: ['!', ['has', 'point_count']],
      // Unvisited playgrounds on top, where markers overlap.
      layout: { ...marker(MARKER_SCALE), 'symbol-sort-key': ['case', visited, 0, 1] },
    },
    {
      id: SELECTED_HALO,
      type: 'circle',
      source: SELECTED_SOURCE,
      paint: { 'circle-radius': (MARKER_SIZE / 2) * SELECTED_SCALE + 3, 'circle-color': contrast },
    },
    { id: SELECTED, type: 'symbol', source: SELECTED_SOURCE, layout: marker(SELECTED_SCALE) },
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
  addMarkers(map, {
    unvisited: ACCENT,
    onUnvisited: INK,
    visited: BRAND,
    onVisited: WHITE,
    badge: VISITED,
    onBadge: WHITE,
    ...themeColours(theme),
  });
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
      if (source) void zoomToCluster(map, source, nearest);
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
 * Fits the map to a tapped cluster's playgrounds, with room for their markers. It goes at least
 * as close as where the cluster splits, and no closer than where a playground opens.
 */
async function zoomToCluster(
  map: MapLibreMap,
  source: GeoJSONSource,
  cluster: MapGeoJSONFeature,
): Promise<void> {
  const id = cluster.properties.cluster_id as number;
  const count = cluster.properties.point_count as number;
  const [splits, leaves] = await Promise.all([
    source.getClusterExpansionZoom(id),
    source.getClusterLeaves(id, count, 0),
  ]);
  const points = leaves.map((leaf) => (leaf.geometry as Point).coordinates as [number, number]);
  const bounds = boundsOf(points);
  const camera =
    bounds &&
    map.cameraForBounds(bounds, { padding: EDGE + MARKER_SIZE, maxZoom: PLAYGROUND_ZOOM });
  const center = camera?.center ?? ((cluster.geometry as Point).coordinates as [number, number]);
  map.easeTo({ center, zoom: Math.max(camera?.zoom ?? splits, splits) });
}

/** The box around points, [west, south, east, north], or undefined for none. */
export function boundsOf(
  points: readonly [number, number][],
): [number, number, number, number] | undefined {
  let bounds: [number, number, number, number] | undefined;
  for (const [lon, lat] of points) {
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
  return boundsOf(
    features
      .filter((p) => p.properties.municipality === municipality)
      .map((p) => p.geometry.coordinates),
  );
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
