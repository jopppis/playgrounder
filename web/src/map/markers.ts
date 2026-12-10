// The playgrounds' markers on the map: a disc with the slide, drawn in Lucide's style.
//
// Every playground is a sky-blue disc with an ink slide. An unvisited one has a yellow ring.
// A visited one has a green ring and a green badge with a check, so the two differ by shape,
// not only by colour. A thin edge around the ring sets the marker off from the map.

import type { Map as MapLibreMap } from 'maplibre-gl';
import { SLIDE } from '../glyph';

export const MARKER = 'playground';
export const VISITED_MARKER = 'playground-visited';

/** The disc's width in CSS pixels at icon-size 1, with its ring and edge. */
export const MARKER_SIZE = 36;
/** The image's width: more than the disc's, for the visited badge at its top right. */
const IMAGE_SIZE = 44;
/** The widths of the edge and the ring. */
const EDGE = 1.5;
const RING = 3;
/** How much of the disc the slide takes. */
const SYMBOL_SIZE = 18;
/** The badge's radius, inside its edge, and how far its centre is from the disc's. */
const BADGE_RADIUS = 7;
const BADGE_OFFSET = 16;

/** Lucide's check. */
const CHECK = ['M20 6 9 17l-5-5'];

export interface MarkerColours {
  /** Inside the ring. */
  fill: string;
  /** The slide. */
  symbol: string;
  /** The ring of an unvisited marker. */
  ring: string;
  /** The ring and badge of a visited marker. */
  visited: string;
  /** The check on the badge. */
  onVisited: string;
  /** Around the ring, between the marker and the map. */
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
  // The edge, the ring and the disc inside it, from the outside in.
  disc(middle, middle, MARKER_SIZE / 2, colours.edge);
  disc(middle, middle, MARKER_SIZE / 2 - EDGE, visited ? colours.visited : colours.ring);
  disc(middle, middle, MARKER_SIZE / 2 - EDGE - RING, colours.fill);

  // Lucide's strokes, at 2 units for the slide and heavier for the small check.
  const symbol = (paths: string[], x: number, y: number, width: number, colour: string) => {
    c.save();
    c.translate(x - width / 2, y - width / 2);
    c.scale(width / 24, width / 24);
    c.lineWidth = paths === CHECK ? 3.5 : 2;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.strokeStyle = colour;
    for (const d of paths) c.stroke(new Path2D(d));
    c.restore();
  };
  symbol(SLIDE, middle, middle, SYMBOL_SIZE, colours.symbol);

  if (visited) {
    const x = middle + BADGE_OFFSET * Math.SQRT1_2;
    const y = middle - BADGE_OFFSET * Math.SQRT1_2;
    disc(x, y, BADGE_RADIUS + EDGE, colours.ground);
    disc(x, y, BADGE_RADIUS, colours.visited);
    symbol(CHECK, x, y, 10, colours.onVisited);
  }
  return c.getImageData(0, 0, size, size);
}
