// Lucide icons (plan decision 4). The lucide package gives each icon as plain SVG elements,
// which this draws with Lucide's own attributes, but with a stroke of 3 units instead of 2. That
// matches the weight of MapLibre's map controls, which look better beside them. Its Preact
// package cost 2 KB more.

import type { IconNode } from 'lucide';
import { h } from 'preact';

/**
 * An icon, hidden from screen readers: the control around it carries the name. `fill`
 * fills the shape, such as a chosen star.
 */
export function Icon({ icon, size = 24, fill }: { icon: IconNode; size?: number; fill?: boolean }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill ? 'currentColor' : 'none'}
      stroke="currentColor"
      stroke-width="3"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {icon.map(([tag, attrs]) => h(tag, attrs))}
    </svg>
  );
}
