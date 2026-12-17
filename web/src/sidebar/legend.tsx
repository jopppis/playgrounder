// The legend of the map's symbols, a page of the sidebar: a playground's marker and a cluster in
// each state, and the smaller marker of a playground without a name. It draws them as the map does (src/map/markers.ts), in the system's
// theme, as the map takes it.

import { useEffect, useRef } from 'preact/hooks';
import { t } from '../i18n';
import {
  drawCluster,
  drawingRatio,
  drawMarker,
  MARKER_IMAGE_SIZE,
  type MarkerColours,
  markerColours,
  UNNAMED_SCALE,
} from '../map/markers';
import { systemTheme } from '../map/style';

/** The count on the legend's clusters. */
const COUNT = 5;

type Draw = (c: CanvasRenderingContext2D, colours: MarkerColours, fontFamily: string) => void;

const MIDDLE = MARKER_IMAGE_SIZE / 2;
const SYMBOLS: { key: string; draw: Draw; label: () => string }[] = [
  {
    key: 'unvisited',
    draw: (c, colours) => drawMarker(c, MIDDLE, MIDDLE, false, colours),
    label: () => t('legendUnvisited'),
  },
  {
    key: 'visited',
    draw: (c, colours) => drawMarker(c, MIDDLE, MIDDLE, true, colours),
    label: () => t('legendVisited'),
  },
  {
    key: 'unnamed',
    draw: (c, colours) => {
      c.translate(MIDDLE, MIDDLE);
      c.scale(UNNAMED_SCALE, UNNAMED_SCALE);
      drawMarker(c, 0, 0, false, colours);
    },
    label: () => t('legendUnnamed'),
  },
  {
    key: 'none',
    draw: (c, colours, font) => drawCluster(c, MIDDLE, MIDDLE, COUNT, 'none', colours, font),
    label: () => t('legendNoneVisited')(COUNT),
  },
  {
    key: 'some',
    draw: (c, colours, font) => drawCluster(c, MIDDLE, MIDDLE, COUNT, 'some', colours, font),
    label: () => t('legendSomeVisited')(COUNT),
  },
  {
    key: 'all',
    draw: (c, colours, font) => drawCluster(c, MIDDLE, MIDDLE, COUNT, 'all', colours, font),
    label: () => t('legendAllVisited')(COUNT),
  },
];

export function Legend() {
  return (
    <ul class="legend">
      {SYMBOLS.map(({ key, draw, label }) => (
        <li key={key}>
          <LegendSymbol draw={draw} />
          {label()}
        </li>
      ))}
    </ul>
  );
}

/**
 * One symbol, as large as on the map, drawn on a canvas once it is on the page. The text beside
 * it says what it is.
 */
function LegendSymbol({ draw }: { draw: Draw }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const c = canvas?.getContext('2d');
    if (!canvas || !c) return;
    const ratio = drawingRatio();
    canvas.width = MARKER_IMAGE_SIZE * ratio;
    canvas.height = MARKER_IMAGE_SIZE * ratio;
    c.scale(ratio, ratio);
    draw(c, markerColours(systemTheme()), getComputedStyle(canvas).fontFamily);
  }, [draw]);
  const width = `${MARKER_IMAGE_SIZE}px`;
  return (
    <span class="legend-symbol" aria-hidden="true">
      <canvas ref={ref} style={{ width, height: width }} />
    </span>
  );
}
