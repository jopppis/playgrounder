// App state shared between components.

import { computed, signal } from '@preact/signals';
import type { Playground, PlaygroundData } from './data';
import type { View } from './hash';
import type { Base } from './map/style';
import { type Filters, filterPlaygrounds } from './sidebar/filters';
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

/** The filters the user has set, which are saved in the browser. */
export const filters = signal<Filters>({});

/** The playgrounds that pass the filters: the ones on the map. */
export const shown = computed(() =>
  filterPlaygrounds(playgrounds.value?.features ?? [], filters.value, visits.value),
);

/** The map's centre and zoom, updated when the map stops moving. */
export const mapView = signal<View | undefined>(undefined);

export type MapTarget = { playground: number } | { bbox: [number, number, number, number] };

/** Where the sidebar asks the map to go. src/map/map-view.tsx moves the map and clears it. */
export const mapTarget = signal<MapTarget | undefined>(undefined);

// The same width as in styles.css.
const WIDE = typeof matchMedia === 'function' ? matchMedia('(min-width: 48rem)') : undefined;

/** Whether the panels go beside the map. On a narrower screen, the sidebar covers the map. */
export const wide = signal(WIDE?.matches ?? true);
WIDE?.addEventListener('change', (event) => {
  wide.value = event.matches;
});

/** Whether the sidebar is open. It starts open beside the map, and closed on a phone. */
export const sidebarOpen = signal(wide.peek());

/**
 * Moves the map to a playground, which opens, or to an area. On a phone, the sidebar closes to
 * show the map.
 */
export function goTo(target: MapTarget): void {
  mapTarget.value = target;
  if (!wide.peek()) sidebarOpen.value = false;
}
