// The base map style: two Protomaps archives layered in one style (plan decision 2).
//
// - Up to zoom 8, the world archive draws everything.
// - From zoom 9, the Finland archive draws everything inside its region. The world archive
//   keeps only its background, earth and water, so the map outside Finland isn't blank.
//
// The layers come from @protomaps/basemaps, which must draw the tile schema major version
// that pg basemap publishes (TILE_SCHEMA_MAJOR in tools/src/pgtools/basemap.py).

import { DARK, type Flavor, LIGHT, layers } from '@protomaps/basemaps';
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import type { Basemap } from '../manifest';

/** The first zoom level the Finland archive draws. The world archive goes to zoom 8. */
export const FINLAND_MINZOOM = 9;

/** World layers that stay under the Finland layers from FINLAND_MINZOOM up. */
const BACKDROP = new Set(['background', 'earth', 'water']);

export type Theme = 'light' | 'dark';
export type Lang = 'fi' | 'en';

const FLAVORS: Record<Theme, Flavor> = { light: LIGHT, dark: DARK };

const ATTRIBUTION =
  '<a href="https://protomaps.com">Protomaps</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

// The package's types leave out `lang`, which its code takes (src/index.ts in 5.7.2).
const protomapsLayers = layers as (
  source: string,
  flavor: Flavor,
  options: { lang: string },
) => LayerSpecification[];

export interface StyleOptions {
  theme: Theme;
  lang: Lang;
  /** The site's origin. MapLibre needs absolute URLs, and the manifest has paths. */
  origin: string;
}

/** The style for the manifest's base map, or a plain background when there is none. */
export function buildStyle(
  basemap: Basemap | undefined,
  options: StyleOptions,
): StyleSpecification {
  const flavor = FLAVORS[options.theme];
  if (!basemap) {
    return {
      version: 8,
      sources: {},
      layers: [
        { id: 'background', type: 'background', paint: { 'background-color': flavor.background } },
      ],
    };
  }
  // Concatenated, not `new URL()`, which would encode the braces of {fontstack} and {range}.
  const url = (path: string) => options.origin + path;
  return {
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
    },
    layers: [
      ...protomapsLayers('world', flavor, { lang: options.lang }).flatMap(worldLayer),
      ...protomapsLayers('finland', flavor, { lang: options.lang }).flatMap(finlandLayer),
    ],
  };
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
