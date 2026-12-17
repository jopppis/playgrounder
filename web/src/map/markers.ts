// How playgrounds and clusters look on the map: their colours, sizes and drawings.
//
// A playground is a marker: a disc with the app's spring rider (src/glyph.ts). An unvisited
// playground is a yellow disc with an ink rider. A visited one is a blue disc with a white rider
// and a green badge with a check at its top right, so the two differ by shape, not only by
// colour. A thin edge sets the marker off from the map. A playground without a name has a smaller
// marker, and from close in a named one has its name beside its marker (src/map/playgrounds.ts).
//
// A cluster is a disc with its count, in the same colours: yellow with an ink count while none
// of its playgrounds are visited, and blue with a white one once some are, with the badge once
// all are. MapLibre draws clusters from src/map/playgrounds.ts, with the badge as an image of its
// own. drawCluster draws one alike for the sidebar's legend.

import type { Map as MapLibreMap } from 'maplibre-gl';
import { GLYPH_EYE, GLYPH_HANDLE, GLYPH_LINES, GLYPH_SHAPE_EDGE, GLYPH_SHAPES } from '../glyph';
import { CheckFatFill } from '../icons';
import type { Theme } from './style';

export const MARKER = 'playground';
export const VISITED_MARKER = 'playground-visited';
export const VISITED_BADGE = 'playground-visited-badge';

/** The disc's width in CSS pixels at icon-size 1, with its edge. */
export const MARKER_SIZE = 40;
/** An unnamed playground's marker, as a share of a named one's. */
export const UNNAMED_SCALE = 0.75;
/** The image's width: more than the disc's, for the visited badge at its top right. */
export const MARKER_IMAGE_SIZE = 46;
/** The edge's width. */
const EDGE = 1.5;
/** The width of the glyph's 24-unit grid. The rider is 22 units high, so 26 px. */
const SYMBOL_SIZE = 28;
/** The badge's radius, inside its edge, and how far its centre is from the disc's. */
const BADGE_RADIUS = 8;
const BADGE_OFFSET = 18;
/** The badge image's width, with the badge's edge. */
const BADGE_SIZE = 2 * (BADGE_RADIUS + EDGE);
/** The check's width on the badge: Phosphor's check-fat, filled, on its 256-unit grid. */
const CHECK_SIZE = 11;

/**
 * A cluster's radius by its number of playgrounds: larger from 10 and from 100 playgrounds. The
 * edge is outside the radius, as MapLibre draws it.
 */
export const CLUSTER_RADII = [17, 20, 24] as const;
export const CLUSTER_STEPS = [10, 100] as const;
export const CLUSTER_EDGE = 2;
export const CLUSTER_TEXT_SIZE = 14;

// The Taivas palette (src/styles.css). The green is the hue between the blue and the yellow, and
// white on it is 4.9:1.
const BRAND = '#1468d7';
const ACCENT = '#fec601';
const GREEN = '#17823b';
const INK = '#0f2a4d';
const WHITE = '#ffffff';

export interface MarkerColours {
  /** An unvisited playground's disc, and its rider. Also a cluster with no visits. */
  unvisited: string;
  onUnvisited: string;
  /** A visited playground's disc, and its rider. Also a cluster with visits. */
  visited: string;
  onVisited: string;
  /** The visited badge, and its check. */
  badge: string;
  onBadge: string;
  /** Around a disc, between it and the map. */
  edge: string;
  /** The map's ground, around the badge and a playground's name. */
  ground: string;
  /** A playground's name on the map. */
  label: string;
}

/**
 * The colours on a theme's map. Yellow is light, so on the light map the edge is ink. On the
 * dark map it is the map's ground.
 */
export function markerColours(theme: Theme): MarkerColours {
  const ground = theme === 'dark' ? '#121212' : WHITE;
  return {
    unvisited: ACCENT,
    onUnvisited: INK,
    visited: BRAND,
    onVisited: WHITE,
    badge: GREEN,
    onBadge: WHITE,
    edge: theme === 'dark' ? ground : INK,
    ground,
    label: theme === 'dark' ? WHITE : INK,
  };
}

/** The pixels per CSS pixel to draw at: the screen's, and at least 2, to stay sharp scaled up. */
export function drawingRatio(): number {
  return Math.max(2, Math.ceil(devicePixelRatio));
}

/** A cluster's radius, without its edge. */
export function clusterRadius(count: number): number {
  const [small, medium, large] = CLUSTER_RADII;
  return count < CLUSTER_STEPS[0] ? small : count < CLUSTER_STEPS[1] ? medium : large;
}

/**
 * Where the badge's centre is from the centre of a disc with this radius, edge included: at its
 * top right, as on a visited marker.
 */
export function badgeOffset(radius: number): [number, number] {
  const distance = (radius * BADGE_OFFSET * Math.SQRT1_2) / (MARKER_SIZE / 2);
  return [distance, -distance];
}

/** Adds both markers and the badge to the map's images, sharp on the screen it is on. */
export function addMarkers(map: MapLibreMap, colours: MarkerColours): void {
  const ratio = drawingRatio();
  const middle = MARKER_IMAGE_SIZE / 2;
  const images = [
    [MARKER, MARKER_IMAGE_SIZE, (c) => drawMarker(c, middle, middle, false, colours)],
    [VISITED_MARKER, MARKER_IMAGE_SIZE, (c) => drawMarker(c, middle, middle, true, colours)],
    [VISITED_BADGE, BADGE_SIZE, (c) => drawBadge(c, BADGE_SIZE / 2, BADGE_SIZE / 2, colours)],
  ] as const satisfies [string, number, (c: CanvasRenderingContext2D) => void][];
  for (const [name, width, draw] of images) {
    if (map.hasImage(name)) continue;
    const c = canvas(width, ratio);
    draw(c);
    const pixels = width * ratio;
    map.addImage(name, c.getImageData(0, 0, pixels, pixels), { pixelRatio: ratio });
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
  // Phosphor's heaviest check, so it shows at this size.
  c.save();
  c.translate(x - CHECK_SIZE / 2, y - CHECK_SIZE / 2);
  c.scale(CHECK_SIZE / 256, CHECK_SIZE / 256);
  c.fillStyle = colours.onBadge;
  c.fill(new Path2D(CheckFatFill.d));
  c.restore();
}

/** A playground's marker, centred on a point. */
export function drawMarker(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  visited: boolean,
  colours: MarkerColours,
): void {
  const fill = visited ? colours.visited : colours.unvisited;
  const symbol = visited ? colours.onVisited : colours.onUnvisited;
  // The edge, and the disc inside it.
  disc(c, x, y, MARKER_SIZE / 2, colours.edge);
  disc(c, x, y, MARKER_SIZE / 2 - EDGE, fill);

  // The rider, on its 24-unit grid.
  c.save();
  c.translate(x - SYMBOL_SIZE / 2, y - SYMBOL_SIZE / 2);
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
    const [dx, dy] = badgeOffset(MARKER_SIZE / 2);
    drawBadge(c, x + dx, y + dy, colours);
  }
}

/**
 * A cluster as MapLibre draws it, centred on a point, with its count in a font family. How many
 * of its playgrounds are visited: none, some or all.
 */
export function drawCluster(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  count: number,
  visited: 'none' | 'some' | 'all',
  colours: MarkerColours,
  fontFamily: string,
): void {
  const radius = clusterRadius(count);
  disc(c, x, y, radius + CLUSTER_EDGE, colours.edge);
  disc(c, x, y, radius, visited === 'none' ? colours.unvisited : colours.visited);
  c.fillStyle = visited === 'none' ? colours.onUnvisited : colours.onVisited;
  c.font = `500 ${CLUSTER_TEXT_SIZE}px ${fontFamily}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(String(count), x, y);
  if (visited === 'all') {
    const [dx, dy] = badgeOffset(radius + CLUSTER_EDGE);
    drawBadge(c, x + dx, y + dy, colours);
  }
}
