// Draws MapLibre's control icons with Lucide, so the map's buttons match the rest of the app
// and follow the theme through currentColor. MapLibre draws them as background images.
//
// Each icon replaces MapLibre's own: the class of its span changes, so none of MapLibre's icon
// rules apply. The location button's states differ by shape and fill (styles.css).

import { createElement, type IconNode, Info, Locate, LocateOff, Minus, Plus } from 'lucide';

/** Lucide's locate-fixed: the crosshair with a dot, which shows once the user is found. */
const LOCATE_FIXED: IconNode = [
  ...Locate,
  ['circle', { cx: 12, cy: 12, r: 3, class: 'locate-dot' }],
];

/** Puts Lucide icons in the map's zoom, location and attribution buttons. */
export function drawControlIcons(container: HTMLElement): void {
  replace(container, '.maplibregl-ctrl-zoom-in', [svg(Plus)]);
  replace(container, '.maplibregl-ctrl-zoom-out', [svg(Minus)]);
  replace(container, '.maplibregl-ctrl-geolocate', [
    svg(LOCATE_FIXED, 'locate'),
    svg(LocateOff, 'locate-off'),
  ]);
  container.querySelector('.maplibregl-ctrl-attrib-button')?.append(svg(Info));
}

function replace(container: HTMLElement, button: string, icons: SVGElement[]): void {
  const span = container.querySelector(`${button} .maplibregl-ctrl-icon`);
  if (!span) return;
  span.className = 'map-icon';
  span.append(...icons);
}

function svg(icon: IconNode, className?: string): SVGElement {
  return createElement(icon, {
    width: 20,
    height: 20,
    'aria-hidden': 'true',
    ...(className && { class: className }),
  });
}
