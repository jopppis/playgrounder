// The playgrounds' markers on the map: a disc with a symbol, drawn in Lucide's style.
//
// An unvisited playground is a disc filled with the accent, with a white slide. A visited one
// is a disc of the map's own ground with an accent ring and a check, so the two differ by fill
// and by symbol, not only by colour.

import type { Map as MapLibreMap } from 'maplibre-gl';

export const MARKER = 'playground';
export const VISITED_MARKER = 'playground-visited';

/** A marker's width in CSS pixels at icon-size 1. */
export const MARKER_SIZE = 30;
/** How much of the marker the symbol takes. */
const SYMBOL_SIZE = 18;

/** A slide and its ladder, on Lucide's 24-unit grid. Lucide has no playground icon. */
export const SLIDE = [
  'M4 21V5',
  'M9 21V7',
  'M4 13h5',
  'M4 7h5',
  'M9 7c4.5 0 6 4 7.5 8.5S19 21 21 21',
];
/** Lucide's check. */
const CHECK = ['M20 6 9 17l-5-5'];

export interface MarkerColours {
  accent: string;
  /** The map's ground: around an unvisited marker and inside a visited one. */
  ground: string;
}

/** Adds both markers to the map's images, sharp on the screen it is on. */
export function addMarkers(map: MapLibreMap, colours: MarkerColours): void {
  const ratio = Math.max(2, Math.ceil(devicePixelRatio));
  for (const [name, visited] of [
    [MARKER, false],
    [VISITED_MARKER, true],
  ] as const) {
    if (!map.hasImage(name)) {
      map.addImage(name, drawMarker(visited, colours, ratio), { pixelRatio: ratio });
    }
  }
}

function drawMarker(visited: boolean, { accent, ground }: MarkerColours, ratio: number) {
  const size = MARKER_SIZE * ratio;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('The browser has no 2D canvas');
  c.scale(ratio, ratio);

  const middle = MARKER_SIZE / 2;
  const edge = visited ? 3 : 2;
  c.beginPath();
  c.arc(middle, middle, middle - edge / 2, 0, 2 * Math.PI);
  c.fillStyle = visited ? ground : accent;
  c.fill();
  c.lineWidth = edge;
  c.strokeStyle = visited ? accent : ground;
  c.stroke();

  // Lucide's 2-unit round strokes, scaled with the symbol.
  c.translate(middle - SYMBOL_SIZE / 2, middle - SYMBOL_SIZE / 2);
  c.scale(SYMBOL_SIZE / 24, SYMBOL_SIZE / 24);
  c.lineWidth = 2;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.strokeStyle = visited ? accent : '#ffffff';
  for (const d of visited ? CHECK : SLIDE) c.stroke(new Path2D(d));
  return c.getImageData(0, 0, size, size);
}
