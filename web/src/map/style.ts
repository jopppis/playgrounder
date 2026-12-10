// The base map style: two Protomaps archives layered in one style (plan decision 2).
//
// - Up to zoom 8, the world archive draws everything.
// - From zoom 9, the Finland archive draws everything inside its region. The world archive
//   keeps only its background, earth and water, so the map outside Finland isn't blank.
//
// The layers come from @protomaps/basemaps, which must draw the tile schema major version
// that pg basemap publishes (TILE_SCHEMA_MAJOR in tools/src/pgtools/basemap.py).
//
// The style also holds Esri's aerial imagery. Switching between the map and the aerial view
// only shows and hides layers, so layers added on top, such as the playgrounds, stay.

import { DARK, type Flavor, LIGHT, layers } from '@protomaps/basemaps';
import type {
  LayerSpecification,
  RasterSourceSpecification,
  StyleSpecification,
} from 'maplibre-gl';
import type { Lang } from '../i18n';
import type { Basemap } from '../manifest';

/** The first zoom level the Finland archive draws. The world archive goes to zoom 8. */
export const FINLAND_MINZOOM = 9;

/** World layers that stay under the Finland layers from FINLAND_MINZOOM up. */
const BACKDROP = new Set(['background', 'earth', 'water']);

export type Theme = 'light' | 'dark';

/** The theme the system asks for. The map and the legend take it when they start. */
export function systemTheme(): Theme {
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
/** The vector map or the aerial imagery. */
export type Base = 'map' | 'aerial';

const FLAVORS: Record<Theme, Flavor> = { light: LIGHT, dark: DARK };

const ATTRIBUTION =
  '<a href="https://protomaps.com">Protomaps</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

/** The base map's sources. Layers of other sources aren't part of the base map. */
const MAP_SOURCES = new Set(['world', 'finland']);
const AERIAL = 'aerial';

// Esri World Imagery, as in the 0.x app: the same tiles, attribution and maximum zoom.
// The pull zone's CSP allows the host (ESRI in tools/src/pgtools/cdn.py).
const AERIAL_SOURCE: RasterSourceSpecification = {
  type: 'raster',
  tiles: [
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  ],
  tileSize: 256,
  maxzoom: 18,
  attribution:
    'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community',
};

// The package's types leave out `lang`, which its code takes (src/index.ts in 5.7.2).
const protomapsLayers = layers as (
  source: string,
  flavor: Flavor,
  options: { lang: string },
) => LayerSpecification[];

export interface StyleOptions {
  theme: Theme;
  lang: Lang;
  base: Base;
  /** The site's origin. MapLibre needs absolute URLs, and the manifest has paths. */
  origin: string;
}

/**
 * The style for the manifest's base map and the aerial imagery. Without a base map in the
 * manifest, the map view is a plain background.
 */
export function buildStyle(
  basemap: Basemap | undefined,
  options: StyleOptions,
): StyleSpecification {
  const flavor = FLAVORS[options.theme];
  const aerialLayer: LayerSpecification = { id: AERIAL, type: 'raster', source: AERIAL };
  if (!basemap) {
    return withBase(
      {
        version: 8,
        sources: { [AERIAL]: AERIAL_SOURCE },
        layers: [
          {
            id: 'background',
            type: 'background',
            paint: { 'background-color': flavor.background },
          },
          aerialLayer,
        ],
      },
      options.base,
    );
  }
  // Concatenated, not `new URL()`, which would encode the braces of {fontstack} and {range}.
  const url = (path: string) => options.origin + path;
  return withBase(
    {
      version: 8,
      glyphs: url(basemap.glyphs),
      sprite: url(`${basemap.sprite}/${options.theme}`),
      sources: {
        world: { type: 'vector', url: `pmtiles://${url(basemap.world)}`, attribution: ATTRIBUTION },
        finland: {
          type: 'vector',
          url: `pmtiles://${url(basemap.finland)}`,
          attribution: ATTRIBUTION,
        },
        [AERIAL]: AERIAL_SOURCE,
      },
      layers: [
        ...protomapsLayers('world', flavor, { lang: options.lang }).flatMap(worldLayer),
        ...protomapsLayers('finland', flavor, { lang: options.lang }).flatMap(finlandLayer),
        aerialLayer,
      ],
    },
    options.base,
  );
}

/**
 * Whether a layer shows with this base map: 'visible', 'none', or undefined for a layer that
 * isn't part of the base map. The background shows with both, behind the aerial imagery
 * while it loads. MapLibre loads no tiles for a source whose layers are all hidden.
 */
export function baseVisibility(
  layer: LayerSpecification,
  base: Base,
): 'visible' | 'none' | undefined {
  const source = 'source' in layer ? layer.source : undefined;
  if (source === AERIAL) return base === 'aerial' ? 'visible' : 'none';
  if (source !== undefined && MAP_SOURCES.has(source)) return base === 'map' ? 'visible' : 'none';
  return undefined;
}

function withBase(style: StyleSpecification, base: Base): StyleSpecification {
  const layers = style.layers.map((layer) => {
    const visibility = baseVisibility(layer, base);
    return visibility
      ? ({ ...layer, layout: { ...layer.layout, visibility } } as LayerSpecification)
      : layer;
  });
  return { ...style, layers };
}

function worldLayer(layer: LayerSpecification): LayerSpecification[] {
  if (BACKDROP.has(layer.id)) return [layer];
  if ((layer.minzoom ?? 0) >= FINLAND_MINZOOM) return [];
  return [{ ...layer, maxzoom: Math.min(layer.maxzoom ?? 24, FINLAND_MINZOOM) }];
}

function finlandLayer(layer: LayerSpecification): LayerSpecification[] {
  if (layer.type === 'background') return [];
  return [
    { ...layer, id: `finland_${layer.id}`, minzoom: Math.max(layer.minzoom ?? 0, FINLAND_MINZOOM) },
  ];
}
