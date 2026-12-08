import type { LayerSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';
import type { Basemap } from '../manifest';
import { baseVisibility, buildStyle, FINLAND_MINZOOM } from './style';

const BASEMAP: Basemap = {
  date: '2026-12-08',
  version: '4.15.2',
  world: '/tiles/world-20261208.pmtiles',
  finland: '/tiles/fi-20261208.pmtiles',
  glyphs: '/basemap/028c18f713ba/fonts/{fontstack}/{range}.pbf',
  sprite: '/basemap/028c18f713ba/sprites/v4',
};
const ORIGIN = 'https://next.leikkipuistokartta.fi';

const OPTIONS = { theme: 'light', lang: 'fi', origin: ORIGIN, base: 'map' } as const;
const style = buildStyle(BASEMAP, OPTIONS);
const layers = style.layers;

function source(layer: LayerSpecification): string | undefined {
  return 'source' in layer ? layer.source : undefined;
}

function shown(layer: LayerSpecification): boolean {
  return layer.layout?.visibility !== 'none';
}

/** Whether a layer draws at this zoom. maxzoom is exclusive. */
function drawsAt(layer: LayerSpecification, zoom: number): boolean {
  return shown(layer) && (layer.minzoom ?? 0) <= zoom && zoom < (layer.maxzoom ?? 24);
}

describe('buildStyle', () => {
  it('reads both archives and the assets from the manifest, as absolute URLs', () => {
    expect(style.sources).toEqual({
      world: expect.objectContaining({ url: `pmtiles://${ORIGIN}/tiles/world-20261208.pmtiles` }),
      finland: expect.objectContaining({ url: `pmtiles://${ORIGIN}/tiles/fi-20261208.pmtiles` }),
      aerial: expect.objectContaining({ type: 'raster', maxzoom: 18 }),
    });
    expect(style.glyphs).toBe(`${ORIGIN}/basemap/028c18f713ba/fonts/{fontstack}/{range}.pbf`);
    expect(style.sprite).toBe(`${ORIGIN}/basemap/028c18f713ba/sprites/v4/light`);
  });

  it('draws only the world archive up to zoom 8', () => {
    const drawn = layers.filter((l) => drawsAt(l, FINLAND_MINZOOM - 0.01));
    expect(new Set(drawn.map(source))).toEqual(new Set([undefined, 'world']));
    expect(drawn.map((l) => l.id)).toEqual(
      expect.arrayContaining(['places_country', 'roads_highway']),
    );
  });

  it('keeps only the world backdrop from zoom 9, under every Finland layer', () => {
    for (const zoom of [FINLAND_MINZOOM, 12, 15, 18]) {
      const world = layers.filter((l) => source(l) !== 'finland' && drawsAt(l, zoom));
      expect(world.map((l) => l.id)).toEqual(['background', 'earth', 'water']);
    }
    const lastWorld = layers.findLastIndex((l) => source(l) === 'world');
    const firstFinland = layers.findIndex((l) => source(l) === 'finland');
    expect(lastWorld).toBeLessThan(firstFinland);
  });

  it('draws every Finland layer from zoom 9 only, with unique ids', () => {
    const finland = layers.filter((l) => source(l) === 'finland');
    expect(finland.length).toBeGreaterThan(50);
    expect(finland.every((l) => (l.minzoom ?? 0) >= FINLAND_MINZOOM)).toBe(true);
    expect(new Set(layers.map((l) => l.id)).size).toBe(layers.length);
  });

  it('labels in the chosen language and uses the theme’s sprite', () => {
    const english = buildStyle(BASEMAP, { ...OPTIONS, theme: 'dark', lang: 'en' });
    expect(JSON.stringify(english.layers)).toContain('name:en');
    expect(JSON.stringify(layers)).toContain('name:fi');
    expect(english.sprite).toBe(`${ORIGIN}/basemap/028c18f713ba/sprites/v4/dark`);
  });

  it('is a plain background without a base map', () => {
    const blank = buildStyle(undefined, OPTIONS);
    expect(Object.keys(blank.sources)).toEqual(['aerial']);
    expect(blank.layers.filter(shown).map((l) => l.type)).toEqual(['background']);
  });
});

describe('base map switch', () => {
  const aerial = buildStyle(BASEMAP, { ...OPTIONS, base: 'aerial' });

  it('shows only the background and the aerial imagery in the aerial view', () => {
    expect(aerial.layers.filter(shown).map((l) => l.id)).toEqual(['background', 'aerial']);
    expect(aerial.layers.at(-1)).toMatchObject({ id: 'aerial', type: 'raster', source: 'aerial' });
  });

  it('hides the aerial imagery in the map view', () => {
    expect(layers.filter(shown).length).toBe(layers.length - 1);
    expect(layers.find((l) => l.id === 'aerial')?.layout).toEqual({ visibility: 'none' });
  });

  it('keeps each layer’s own layout', () => {
    const label = aerial.layers.find((l) => l.id === 'places_country');
    expect(label?.layout).toMatchObject({ visibility: 'none', 'text-field': expect.anything() });
  });

  it('tells which layers belong to the base map', () => {
    for (const layer of layers) {
      const id = layer.id;
      expect(baseVisibility(layer, 'aerial'), id).toBe(
        id === 'background' ? undefined : id === 'aerial' ? 'visible' : 'none',
      );
    }
    const playgrounds: LayerSpecification = { id: 'p', type: 'circle', source: 'playgrounds' };
    expect(baseVisibility(playgrounds, 'map')).toBeUndefined();
    expect(baseVisibility(playgrounds, 'aerial')).toBeUndefined();
  });
});
