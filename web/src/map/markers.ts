// The playgrounds' markers on the map: a disc with the app's spring rider (src/glyph.ts).
//
// An unvisited playground is a yellow disc with an ink rider. A visited one is a blue disc with
// a white rider and a green badge with a check at its top right, so the two differ by shape, not
// only by colour. A thin edge sets the marker off from the map. A fully visited cluster has the
// same badge, as an image of its own.

import type { Map as MapLibreMap } from 'maplibre-gl';
import { GLYPH_EYE, GLYPH_HANDLE, GLYPH_LINES, GLYPH_SHAPE_EDGE, GLYPH_SHAPES } from '../glyph';

export const MARKER = 'playground';
export const VISITED_MARKER = 'playground-visited';
export const VISITED_BADGE = 'playground-visited-badge';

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
/** The badge image's width, with the badge's edge. */
const BADGE_SIZE = 2 * (BADGE_RADIUS + EDGE);
/** Lucide's check, and its width on the badge. */
const CHECK = 'M20 6 9 17l-5-5';
const CHECK_SIZE = 11;

/**
 * Where the badge's centre is from the centre of a disc with this radius, edge included: at its
 * top right, as on a visited marker.
 */
export function badgeOffset(radius: number): [number, number] {
  const distance = (radius * BADGE_OFFSET * Math.SQRT1_2) / (MARKER_SIZE / 2);
  return [distance, -distance];
}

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

/** Adds both markers and the badge to the map's images, sharp on the screen it is on. */
export function addMarkers(map: MapLibreMap, colours: MarkerColours): void {
  const ratio = Math.max(2, Math.ceil(devicePixelRatio));
  const images = [
    [MARKER, () => drawMarker(false, colours, ratio)],
    [VISITED_MARKER, () => drawMarker(true, colours, ratio)],
    [VISITED_BADGE, () => drawBadgeImage(colours, ratio)],
  ] as const;
  for (const [name, draw] of images) {
    if (!map.hasImage(name)) map.addImage(name, draw(), { pixelRatio: ratio });
  }
}

/** A canvas this many CSS pixels wide and high, drawn on in CSS pixels. */
function canvas(width: number, ratio: number): CanvasRenderingContext2D {
  const element = document.createElement('canvas');
  element.width = width * ratio;
  element.height = width * ratio;
  const c = element.getContext('2d');
  if (!c) throw new Error('The browser has no 2D canvas');
  c.scale(ratio, ratio);
  return c;
}

function disc(c: CanvasRenderingContext2D, x: number, y: number, radius: number, colour: string) {
  c.beginPath();
  c.arc(x, y, radius, 0, 2 * Math.PI);
  c.fillStyle = colour;
  c.fill();
}

/** The badge, with its edge, centred on a point. */
function drawBadge(c: CanvasRenderingContext2D, x: number, y: number, colours: MarkerColours) {
  disc(c, x, y, BADGE_RADIUS + EDGE, colours.ground);
  disc(c, x, y, BADGE_RADIUS, colours.badge);
  // Lucide's check, heavier than its 2 units, so it shows at this size.
  c.save();
  c.translate(x - CHECK_SIZE / 2, y - CHECK_SIZE / 2);
  c.scale(CHECK_SIZE / 24, CHECK_SIZE / 24);
  c.lineWidth = 3.5;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.strokeStyle = colours.onBadge;
  c.stroke(new Path2D(CHECK));
  c.restore();
}

function drawBadgeImage(colours: MarkerColours, ratio: number) {
  const c = canvas(BADGE_SIZE, ratio);
  drawBadge(c, BADGE_SIZE / 2, BADGE_SIZE / 2, colours);
  return c.getImageData(0, 0, BADGE_SIZE * ratio, BADGE_SIZE * ratio);
}

function drawMarker(visited: boolean, colours: MarkerColours, ratio: number) {
  const fill = visited ? colours.visited : colours.unvisited;
  const symbol = visited ? colours.onVisited : colours.onUnvisited;
  const c = canvas(IMAGE_SIZE, ratio);

  const middle = IMAGE_SIZE / 2;
  // The edge, and the disc inside it.
  disc(c, middle, middle, MARKER_SIZE / 2, colours.edge);
  disc(c, middle, middle, MARKER_SIZE / 2 - EDGE, fill);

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
  disc(c, eyeX, eyeY, eyeRadius, fill);
  c.restore();

  if (visited) {
    const [x, y] = badgeOffset(MARKER_SIZE / 2);
    drawBadge(c, middle + x, middle + y, colours);
  }
  return c.getImageData(0, 0, IMAGE_SIZE * ratio, IMAGE_SIZE * ratio);
}
