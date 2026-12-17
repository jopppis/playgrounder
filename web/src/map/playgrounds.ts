// The playgrounds on the map: clusters, single playgrounds and the open one.
//
// MapLibre clusters the playgrounds in its worker. Visits live only in the browser, so the
// app marks each feature visited before handing the data over, and the clusters count them.
// The open playground has a source of its own, so it shows even inside a cluster.
//
// A playground without a name has a smaller marker. From close in, a named one has its name
// beside its marker, where it doesn't cover another name.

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
import { askToDiscard } from '../discard';
import {
  menuOpen,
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
  CLUSTER_EDGE,
  CLUSTER_RADII,
  CLUSTER_STEPS,
  CLUSTER_TEXT_SIZE,
  MARKER,
  MARKER_SIZE,
  markerColours,
  UNNAMED_SCALE,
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
/**
 * How close, in pixels, playgrounds are when they cluster: a marker's width, so only those whose
 * markers would nearly touch.
 */
const CLUSTER_RADIUS = 40;
/** How far in the map goes to show a playground. */
export const PLAYGROUND_ZOOM = 15;
/** How far from a tap, in pixels, a playground still counts as tapped. */
const TAP_TOLERANCE = 12;
/** How close to the map's edge, in pixels, the open playground may be before the map moves. */
const EDGE = 40;

// Playground data is partly from OpenStreetMap. On the vector map, MapLibre leaves this out
// because the base map's attribution contains it. On the aerial imagery it shows.
const ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

/** The zoom from which named playgrounds have their names on the map. */
export const LABEL_ZOOM = 13;
/** A name's size, and its gap from the marker, in pixels. */
const LABEL_SIZE = 12;
const LABEL_GAP = 2;

const EMPTY: FeatureCollection<Point> = { type: 'FeatureCollection', features: [] };

const CLUSTERS = 'playground-clusters';
const CLUSTER_BADGES = 'playground-cluster-badges';
const CLUSTER_COUNTS = 'playground-cluster-counts';
const LABELS = 'playground-labels';
const POINTS = 'playground-points';
const SELECTED_LABEL = 'playground-selected-label';
const SELECTED_HALO = 'playground-selected-halo';
const SELECTED = 'playground-selected';
/**
 * Layers that open a playground or a cluster when tapped, names included. The name layers exist
 * only with glyphs, and MapLibre answers nothing to a query that names a missing layer.
 */
const TAPPABLE = [SELECTED, SELECTED_LABEL, POINTS, LABELS, CLUSTERS];

/**
 * The features MapLibre gets: only what the map draws, with each playground's visited state and
 * its name, if it has one.
 */
export function toSourceData(
  features: readonly Playground[],
  visited: ReadonlySet<number>,
): FeatureCollection<Point, { visited: boolean; name?: string }> {
  return {
    type: 'FeatureCollection',
    features: features.map((p) => ({
      type: 'Feature',
      id: p.id,
      geometry: p.geometry,
      properties: {
        visited: visited.has(p.id),
        ...(p.properties.name !== undefined && { name: p.properties.name }),
      },
    })),
  };
}

/**
 * Which single playgrounds have their names on the map: the named ones, except the open one,
 * whose name has a layer of its own, further from its larger marker.
 */
export function labelFilter(selected: number | undefined): ExpressionSpecification {
  return ['all', ['!', ['has', 'point_count']], ['has', 'name'], ['!=', ['id'], selected ?? -1]];
}

/** The open playground's halo: the colour that stands out most on a theme's map. */
const HALO: Record<Theme, string> = { light: '#1a1a1a', dark: '#ffffff' };

/**
 * A size that follows the markers' scale: 1 from zoom 15 in, and 0.8 from zoom 12 out, where the
 * map shows many.
 */
function byMarkerScale(
  at: (scale: number) => number | ExpressionSpecification,
): ExpressionSpecification {
  return ['interpolate', ['linear'], ['zoom'], 12, at(0.8), 15, at(1)];
}
/** The open playground's marker, larger than the others at every zoom. */
const SELECTED_SCALE = 1.35;

/**
 * The layers, bottom to top: clusters, their badges and counts, the names and markers of single
 * playgrounds, and the open one's name and marker, with its halo. src/map/markers.ts describes
 * how they look. Counts and names need the base map's glyphs.
 */
export function playgroundLayers(theme: Theme, glyphs: boolean): LayerSpecification[] {
  const colours = markerColours(theme);
  const visited: ExpressionSpecification = ['to-boolean', ['get', 'visited']];
  const named: ExpressionSpecification = ['has', 'name'];
  // A value by whether the playground has a name: its marker is smaller without one.
  const byName = (at: (scale: number) => number) =>
    ['case', named, at(1), at(UNNAMED_SCALE)] as ExpressionSpecification;
  const allVisited: ExpressionSpecification = [
    '==',
    ['to-number', ['get', 'visited']],
    ['to-number', ['get', 'point_count']],
  ];
  const noneVisited: ExpressionSpecification = ['==', ['to-number', ['get', 'visited']], 0];
  const marker = (scale: number) => ({
    'icon-image': ['case', visited, VISITED_MARKER, MARKER] as ExpressionSpecification,
    'icon-size': byMarkerScale((zoomed) => byName((share) => zoomed * share * scale)),
    'icon-allow-overlap': true,
    'icon-ignore-placement': true,
  });
  // A name beside a marker this many times the usual size: below it, or above or beside it
  // where there is room. Markers ignore names, so a name can show under another's marker.
  const label = (scale: number) => ({
    minzoom: LABEL_ZOOM,
    layout: {
      'text-field': ['get', 'name'] as ExpressionSpecification,
      'text-font': ['Noto Sans Medium'],
      'text-size': LABEL_SIZE,
      'text-max-width': 8,
      'text-variable-anchor': ['top', 'bottom', 'left', 'right'] as (
        | 'top'
        | 'bottom'
        | 'left'
        | 'right'
      )[],
      'text-radial-offset': byMarkerScale(
        (zoomed) => ((MARKER_SIZE / 2) * zoomed * scale + LABEL_GAP) / LABEL_SIZE,
      ),
    },
    paint: {
      'text-color': colours.label,
      'text-halo-color': colours.ground,
      'text-halo-width': 1.5,
    },
  });

  // A value by a cluster's size, as its radius goes.
  const [from10, from100] = CLUSTER_STEPS;
  const bySize = (small: unknown, medium: unknown, large: unknown) =>
    [
      'step',
      ['get', 'point_count'],
      small,
      from10,
      medium,
      from100,
      large,
    ] as ExpressionSpecification;
  const [badgeSmall, badgeMedium, badgeLarge] = CLUSTER_RADII.map((radius) => [
    'literal',
    badgeOffset(radius + CLUSTER_EDGE),
  ]);

  const layers: LayerSpecification[] = [
    {
      id: CLUSTERS,
      type: 'circle',
      source: SOURCE,
      filter: ['has', 'point_count'],
      paint: {
        'circle-radius': bySize(...CLUSTER_RADII),
        'circle-color': ['case', noneVisited, colours.unvisited, colours.visited],
        'circle-stroke-width': CLUSTER_EDGE,
        'circle-stroke-color': colours.edge,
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
  if (glyphs) {
    layers.push({
      id: CLUSTER_COUNTS,
      type: 'symbol',
      source: SOURCE,
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        'text-font': ['Noto Sans Medium'],
        'text-size': CLUSTER_TEXT_SIZE,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: { 'text-color': ['case', noneVisited, colours.onUnvisited, colours.onVisited] },
    });
    layers.push({
      id: LABELS,
      type: 'symbol',
      source: SOURCE,
      filter: labelFilter(undefined),
      ...label(1),
    });
  }
  layers.push({
    id: POINTS,
    type: 'symbol',
    source: SOURCE,
    filter: ['!', ['has', 'point_count']],
    // Unvisited playgrounds on top where markers overlap, and of those, the smaller unnamed ones.
    layout: {
      ...marker(1),
      'symbol-sort-key': ['+', ['case', visited, 0, 2], ['case', named, 0, 1]],
    },
  });
  if (glyphs) {
    layers.push({
      id: SELECTED_LABEL,
      type: 'symbol',
      source: SELECTED_SOURCE,
      filter: named,
      ...label(SELECTED_SCALE),
    });
  }
  layers.push(
    {
      id: SELECTED_HALO,
      type: 'circle',
      source: SELECTED_SOURCE,
      paint: {
        'circle-radius': byMarkerScale((zoomed) =>
          byName((share) => (MARKER_SIZE / 2) * zoomed * share * SELECTED_SCALE + 3),
        ),
        'circle-color': HALO[theme],
      },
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
    clusterRadius: CLUSTER_RADIUS,
    // Each cluster's number of visited playgrounds.
    clusterProperties: { visited: ['+', ['case', ['to-boolean', ['get', 'visited']], 1, 0]] },
    attribution: ATTRIBUTION,
  });
  map.addSource(SELECTED_SOURCE, { type: 'geojson', data: EMPTY });
  addMarkers(map, markerColours(theme));
  for (const layer of playgroundLayers(theme, Boolean(map.getStyle().glyphs))) {
    map.addLayer(layer);
  }
  const tappable = TAPPABLE.filter((id) => map.getLayer(id));
  const source = map.getSource<GeoJSONSource>(SOURCE);
  const selectedSource = map.getSource<GeoJSONSource>(SELECTED_SOURCE);

  // The playgrounds that pass the filters. The open one shows even when they hide it.
  const stopData = effect(() => {
    void source?.setData(toSourceData(shown.value, visitedIds.value));
  });
  const stopSelected = effect(() => {
    const playground = selected.value;
    void selectedSource?.setData(playground ? toSourceData([playground], visitedIds.value) : EMPTY);
    if (map.getLayer(LABELS)) map.setFilter(LABELS, labelFilter(playground?.id));
  });

  const onClick = (event: MapMouseEvent) => {
    // A click on the map closes the home page's list of pages.
    menuOpen.value = false;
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
      { layers: tappable },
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
      askToDiscard(() => {
        selectedId.value = undefined;
      });
    } else if (nearest.layer.id === CLUSTERS) {
      if (source) void zoomToCluster(map, source, nearest);
    } else {
      const id = Number(nearest.id);
      if (id !== selectedId.peek()) {
        askToDiscard(() => {
          selectedId.value = id;
        });
      }
    }
  };
  const subscriptions = [
    map.on('click', onClick),
    map.on('mouseenter', tappable, () => {
      map.getCanvas().style.cursor = 'pointer';
    }),
    map.on('mouseleave', tappable, () => {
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
 * Keeps the open playground in view: when it opens off the map's edge or under the panel, and
 * when the screen gets smaller over it, as when a phone turns. A playground the user has moved
 * off the map stays off it, and so does one the user is moving under the pin. A new size of the
 * panel moves the map's padding, which reveals the playground itself (src/map/map-view.tsx).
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
    // Where the playground is on the screen. The map keeps its centre as it resizes, so this is
    // close to where it was before.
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

/**
 * Centres the map on a playground that is off it or close to its edge, or under the part of it
 * that the panel covers (the map's padding).
 */
export function reveal(map: MapLibreMap, playground: Playground): void {
  const { x, y } = map.project(playground.geometry.coordinates);
  // The canvas has the size the map works with. The container may already have a new size,
  // which the map takes up a moment later, with a resize event.
  const { clientWidth: width, clientHeight: height } = map.getCanvas();
  const pad = map.getPadding();
  const [left, top] = [EDGE + (pad.left ?? 0), EDGE + (pad.top ?? 0)];
  const [right, bottom] = [width - EDGE - (pad.right ?? 0), height - EDGE - (pad.bottom ?? 0)];
  if (x < left || y < top || x > right || y > bottom) {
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
