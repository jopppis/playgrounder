// App state shared between components.

import { signal } from '@preact/signals';
import type { Base } from './map/style';

/** Which base map is shown. */
export const base = signal<Base>('map');

/** The id of the open playground, which the URL hash holds as &p=123. */
export const selectedId = signal<number | undefined>(undefined);
