// App state shared between components.

import { computed, signal } from '@preact/signals';
import type { Playground, PlaygroundData } from './data';
import type { Base } from './map/style';

/** Which base map is shown. */
export const base = signal<Base>('map');

/** The playground file, once it has loaded. */
export const playgrounds = signal<PlaygroundData | undefined>(undefined);

export const playgroundsById = computed(
  () => new Map<number, Playground>(playgrounds.value?.features.map((p) => [p.id, p])),
);

/** The ids of the playgrounds the user has visited. The local store fills it (plan step 19). */
export const visitedIds = signal<ReadonlySet<number>>(new Set());

/** The id of the open playground, which the URL hash holds as &p=123. */
export const selectedId = signal<number | undefined>(undefined);

/** The open playground, if it is in the data. */
export const selected = computed(() =>
  selectedId.value === undefined ? undefined : playgroundsById.value.get(selectedId.value),
);
