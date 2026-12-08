import type { LayerSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';
import type { Basemap } from '../manifest';
import { buildStyle, FINLAND_MINZOOM } from './style';

const BASEMAP: Basemap = {
  date: '2026-12-08',
  version: '4.15.2',
  world: '/tiles/world-20261208.pmtiles',
  finland: '/tiles/fi-20261208.pmtiles',
  glyphs: '/basemap/028c18f713ba/fonts/{fontstack}/{range}.pbf',
  sprite: '/basemap/028c18f713ba/sprites/v4',
};
const ORIGIN = 'https://next.leikkipuistokartta.fi';

const style = buildStyle(BASEMAP, { theme: 'light', lang: 'fi', origin: ORIGIN });
const layers = style.layers;

function source(layer: LayerSpecification): string | undefined {
  return 'source' in layer ? layer.source : undefined;
}

/** Whether a layer draws at this zoom. maxzoom is exclusive. */
function drawsAt(layer: LayerSpecification, zoom: number): boolean {
  return (layer.minzoom ?? 0) <= zoom && zoom < (layer.maxzoom ?? 24);
}

describe('buildStyle', () => {
  it('reads both archives and the assets from the manifest, as absolute URLs', () => {
    expect(style.sources).toEqual({
      world: expect.objectContaining({ url: `pmtiles://${ORIGIN}/tiles/world-20261208.pmtiles` }),
      finland: expect.objectContaining({ url: `pmtiles://${ORIGIN}/tiles/fi-20261208.pmtiles` }),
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
    const english = buildStyle(BASEMAP, { theme: 'dark', lang: 'en', origin: ORIGIN });
    expect(JSON.stringify(english.layers)).toContain('name:en');
    expect(JSON.stringify(layers)).toContain('name:fi');
    expect(english.sprite).toBe(`${ORIGIN}/basemap/028c18f713ba/sprites/v4/dark`);
  });

  it('is a plain background without a base map', () => {
    const blank = buildStyle(undefined, { theme: 'light', lang: 'fi', origin: ORIGIN });
    expect(blank.sources).toEqual({});
    expect(blank.layers.map((l) => l.type)).toEqual(['background']);
  });
});
