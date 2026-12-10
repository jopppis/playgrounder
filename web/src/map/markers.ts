// The playgrounds' markers on the map: a disc with the app's spring rider (src/glyph.ts).
//
// An unvisited playground is a yellow disc with an ink rider. A visited one is a blue disc with
// a white rider and a green badge with a check at its top right, so the two differ by shape, not
// only by colour. A thin edge sets the marker off from the map.

import type { Map as MapLibreMap } from 'maplibre-gl';
import { GLYPH_EYE, GLYPH_HANDLE, GLYPH_LINES, GLYPH_SHAPE_EDGE, GLYPH_SHAPES } from '../glyph';

export const MARKER = 'playground';
export const VISITED_MARKER = 'playground-visited';

/** The disc's width in CSS pixels at icon-size 1, with its edge. */
export const MARKER_SIZE = 40;
/** The image's width: more than the disc's, for the visited badge at its top right. */
const IMAGE_SIZE = 46;
/** The edge's width. */
const EDGE = 1.5;
/** The width of the glyph's 24-unit grid. The rider is 22 units high, so 26 px. */
const SYMBOL_SIZE = 28;
/** The badge's radius, inside its edge, and how far its centre is from the disc's. */
const BADGE_RADIUS = 8;
const BADGE_OFFSET = 18;
/** Lucide's check, and its width on the badge. */
const CHECK = 'M20 6 9 17l-5-5';
const CHECK_SIZE = 11;

export interface MarkerColours {
  /** An unvisited playground's disc, and its rider. */
  unvisited: string;
  onUnvisited: string;
  /** A visited playground's disc, and its rider. */
  visited: string;
  onVisited: string;
  /** The visited badge, and its check. */
  badge: string;
  onBadge: string;
  /** Around the disc, between the marker and the map. */
  edge: string;
  /** The map's ground, around the badge. */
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

function drawMarker(visited: boolean, colours: MarkerColours, ratio: number) {
  const fill = visited ? colours.visited : colours.unvisited;
  const symbol = visited ? colours.onVisited : colours.onUnvisited;
  const size = IMAGE_SIZE * ratio;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('The browser has no 2D canvas');
  c.scale(ratio, ratio);

  const middle = IMAGE_SIZE / 2;
  const disc = (x: number, y: number, radius: number, colour: string) => {
    c.beginPath();
    c.arc(x, y, radius, 0, 2 * Math.PI);
    c.fillStyle = colour;
    c.fill();
  };
  // The edge, and the disc inside it.
  disc(middle, middle, MARKER_SIZE / 2, colours.edge);
  disc(middle, middle, MARKER_SIZE / 2 - EDGE, fill);

  // The rider, on its 24-unit grid.
  c.save();
  c.translate(middle - SYMBOL_SIZE / 2, middle - SYMBOL_SIZE / 2);
  c.scale(SYMBOL_SIZE / 24, SYMBOL_SIZE / 24);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.fillStyle = symbol;
  c.strokeStyle = symbol;
  c.lineWidth = GLYPH_SHAPE_EDGE;
  for (const d of GLYPH_SHAPES) {
    const shape = new Path2D(d);
    c.fill(shape);
    c.stroke(shape);
  }
  for (const { d, width } of GLYPH_LINES) {
    c.lineWidth = width;
    c.stroke(new Path2D(d));
  }
  const handle = new Path2D(GLYPH_HANDLE.d);
  c.lineWidth = GLYPH_HANDLE.gap;
  c.strokeStyle = fill;
  c.stroke(handle);
  c.lineWidth = GLYPH_HANDLE.width;
  c.strokeStyle = symbol;
  c.stroke(handle);
  const [eyeX, eyeY, eyeRadius] = GLYPH_EYE;
  disc(eyeX, eyeY, eyeRadius, fill);
  c.restore();

  if (visited) {
    const x = middle + BADGE_OFFSET * Math.SQRT1_2;
    const y = middle - BADGE_OFFSET * Math.SQRT1_2;
    disc(x, y, BADGE_RADIUS + EDGE, colours.ground);
    disc(x, y, BADGE_RADIUS, colours.badge);
    // Lucide's check, heavier than its 2 units, so it shows at this size.
    c.translate(x - CHECK_SIZE / 2, y - CHECK_SIZE / 2);
    c.scale(CHECK_SIZE / 24, CHECK_SIZE / 24);
    c.lineWidth = 3.5;
    c.strokeStyle = colours.onBadge;
    c.stroke(new Path2D(CHECK));
  }
  return c.getImageData(0, 0, size, size);
}
