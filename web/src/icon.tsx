// Draws an icon of src/icons.ts.

import type { IconShape } from './icons';

/**
 * An icon, hidden from screen readers: the control around it carries the name. An icon with a
 * filled shape draws it below the outline, in the `.icon-fill` colour of its place, and `fill`
 * marks it filled, such as a chosen star (src/styles.css).
 */
export function Icon({
  icon,
  size = 24,
  fill,
}: {
  icon: IconShape;
  size?: number;
  fill?: boolean;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 256 256"
      fill="currentColor"
      class={fill ? 'filled' : undefined}
      aria-hidden="true"
    >
      {icon.fill && <path class="icon-fill" d={icon.fill} />}
      <path d={icon.d} />
    </svg>
  );
}
