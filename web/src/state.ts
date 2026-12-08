// App state shared between components.

import { computed, signal } from '@preact/signals';
import type { Playground, PlaygroundData } from './data';
import type { Base } from './map/style';
import { isVisited, type Visit } from './store/visits';

/** Which base map is shown. */
export const base = signal<Base>('map');

/** The playground file, once it has loaded. */
export const playgrounds = signal<PlaygroundData | undefined>(undefined);

export const playgroundsById = computed(
  () => new Map<number, Playground>(playgrounds.value?.features.map((p) => [p.id, p])),
);

/** The user's visits by playground id, tombstones included. src/store/local.ts fills it. */
export const visits = signal<ReadonlyMap<number, Visit>>(new Map());

/** The ids of the playgrounds the user has visited. */
export const visitedIds = computed<ReadonlySet<number>>(
  () => new Set([...visits.value.values()].filter(isVisited).map((v) => v.playgroundId)),
);

/** The id of the open playground, which the URL hash holds as &p=123. */
export const selectedId = signal<number | undefined>(undefined);

/** The open playground, if it is in the data. */
export const selected = computed(() =>
  selectedId.value === undefined ? undefined : playgroundsById.value.get(selectedId.value),
);
