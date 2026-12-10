// The playgrounds' markers on the map: a disc with the slide, drawn in Lucide's style.
//
// An unvisited playground is a yellow disc with an ink slide, and a visited one a green disc
// with a white slide. The yellow is light and the green dark, so the two differ by lightness,
// not only by hue. A thin edge sets the marker off from the map.

import type { Map as MapLibreMap } from 'maplibre-gl';
import { SLIDE } from '../glyph';

export const MARKER = 'playground';
export const VISITED_MARKER = 'playground-visited';

/** The disc's width in CSS pixels at icon-size 1, with its edge. */
export const MARKER_SIZE = 36;
/** The edge's width. */
const EDGE = 1.5;
/** How much of the disc the slide takes. */
const SYMBOL_SIZE = 18;

export interface MarkerColours {
  /** An unvisited playground's disc, and its slide. */
  unvisited: string;
  onUnvisited: string;
  /** A visited playground's disc, and its slide. */
  visited: string;
  onVisited: string;
  /** Around the disc, between the marker and the map. */
  edge: string;
}

/** Adds both markers to the map's images, sharp on the screen it is on. */
export function addMarkers(map: MapLibreMap, colours: MarkerColours): void {
  const ratio = Math.max(2, Math.ceil(devicePixelRatio));
  for (const [name, fill, symbol] of [
    [MARKER, colours.unvisited, colours.onUnvisited],
    [VISITED_MARKER, colours.visited, colours.onVisited],
  ] as const) {
    if (!map.hasImage(name)) {
      map.addImage(name, drawMarker(fill, symbol, colours.edge, ratio), { pixelRatio: ratio });
    }
  }
}

function drawMarker(fill: string, symbol: string, edge: string, ratio: number) {
  const size = MARKER_SIZE * ratio;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('The browser has no 2D canvas');
  c.scale(ratio, ratio);

  const middle = MARKER_SIZE / 2;
  // The edge, and the disc inside it.
  for (const [radius, colour] of [
    [middle, edge],
    [middle - EDGE, fill],
  ] as const) {
    c.beginPath();
    c.arc(middle, middle, radius, 0, 2 * Math.PI);
    c.fillStyle = colour;
    c.fill();
  }

  // The slide, in Lucide's 2-unit strokes on its 24-unit grid.
  c.translate(middle - SYMBOL_SIZE / 2, middle - SYMBOL_SIZE / 2);
  c.scale(SYMBOL_SIZE / 24, SYMBOL_SIZE / 24);
  c.lineWidth = 2;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.strokeStyle = symbol;
  for (const d of SLIDE) c.stroke(new Path2D(d));
  return c.getImageData(0, 0, size, size);
}
