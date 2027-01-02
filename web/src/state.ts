// App state shared between components.

import { computed, signal } from '@preact/signals';
import type { Playground, PlaygroundData } from './data';
import type { View } from './hash';
import type { Base } from './map/style';
import { baseFilters, type Filters, filterPlaygrounds } from './sidebar/filters';
import type { LonLat } from './sidebar/geo';
import type { SyncGone, SyncOn } from './store/db';
import { applyEdits, type Edit } from './store/edits';
import { isVisited, type Visit } from './store/visits';

/** Which base map is shown. */
export const base = signal<Base>('map');

/** The map app the user chose, as saved. The device may not list it. */
export const mapApp = signal<unknown>(undefined);

/** The published playground file, once it has loaded. */
export const master = signal<PlaygroundData | undefined>(undefined);

/** The published playgrounds by id. */
export const masterById = computed(
  () => new Map<number, Playground>(master.value?.features.map((p) => [p.id, p])),
);

/**
 * The user's edits to the playgrounds by playground id, tombstones included. src/store/local.ts
 * fills it.
 */
export const edits = signal<ReadonlyMap<number, Edit>>(new Map());

/** The playgrounds as this browser shows them: the published file with the user's edits. */
export const playgrounds = computed<PlaygroundData | undefined>(() => {
  const data = master.value;
  return data && { ...data, features: applyEdits(data, edits.value) };
});

export const playgroundsById = computed(
  () => new Map<number, Playground>(playgrounds.value?.features.map((p) => [p.id, p])),
);

/** The user's visits by playground id, tombstones included. src/store/local.ts fills it. */
export const visits = signal<ReadonlyMap<number, Visit>>(new Map());

/**
 * Whether this browser holds anything for a backup to save. The tombstones of discarded edits
 * alone don't count.
 */
export const hasData = computed(
  () => visits.value.size > 0 || [...edits.value.values()].some((edit) => !edit.deleted),
);

/**
 * Sync between browsers, as saved: on, stopped because the copy was gone, or undefined while
 * off. src/store/local.ts fills it.
 */
export const sync = signal<SyncOn | SyncGone | undefined>(undefined);

/** When the user last exported a backup, or undefined before the first one. */
export const lastBackupAt = signal<string | undefined>(undefined);

/** The ids of the playgrounds the user has visited. */
export const visitedIds = computed<ReadonlySet<number>>(
  () => new Set([...visits.value.values()].filter(isVisited).map((v) => v.playgroundId)),
);

/** The id of the open playground, which the URL hash holds as &p=123. */
export const selectedId = signal<number | undefined>(undefined);

/**
 * While the user places a playground on the map: a new one, or the open one, which moves. The
 * map then shows a pin at its centre, and the user moves the map under it.
 */
export const placing = signal<'add' | 'move' | undefined>(undefined);

/** Whether the open playground's edit form is open (src/details/details.tsx). */
export const editingPlayground = signal(false);

/** Whether a form is open whose changes closing the playground would lose. */
export function formOpen(): boolean {
  return placing.peek() !== undefined || editingPlayground.peek();
}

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

/**
 * The playgrounds that the counts and statistics count: all of them but the unnamed ones that
 * the filters leave out by default.
 */
export const counted = computed(() =>
  filterPlaygrounds(playgrounds.value?.features ?? [], baseFilters(filters.value), visits.value),
);

/** The map's centre and zoom, updated when the map stops moving. */
export const mapView = signal<View | undefined>(undefined);

/** The map's centre, or the middle of Finland before the map has started. */
export const mapCentre = computed<LonLat>(() => {
  const view = mapView.value;
  return view ? [view.lon, view.lat] : [25, 64];
});

/** A playground, which then opens, or a municipality, whose playgrounds the map fits. */
export type MapTarget = { playground: number } | { municipality: string };

/** Where the sidebar asks the map to go. src/map/map-view.tsx moves the map and clears it. */
export const mapTarget = signal<MapTarget | undefined>(undefined);

// The same width as in styles.css.
const WIDE = typeof matchMedia === 'function' ? matchMedia('(min-width: 48rem)') : undefined;

/** Whether the screen is wide: a panel at the map's top left, rather than a bottom sheet. */
export const wide = signal(WIDE?.matches ?? true);
WIDE?.addEventListener('change', (event) => {
  wide.value = event.matches;
});

/**
 * Whether the panel is open: home or a page, rather than only the search field. It starts open,
 * or as a reload left it, or closed where the user closed it (src/app.tsx).
 */
export const sidebarOpen = signal(false);

/** Whether a playground is open, or one is being added: the panel then shows it. */
export const detailsOpen = computed(
  () => selectedId.value !== undefined || placing.value === 'add',
);

/** How much of the map the panel covers, at its left and bottom, in CSS pixels. */
export interface MapInset {
  left: number;
  bottom: number;
}

/**
 * The part of the map the panel covers. The map counts its centre in the rest
 * (src/map/map-view.tsx).
 */
export const mapInset = signal<MapInset>({ left: 0, bottom: 0 });

/** The sidebar's pages. The home page has the search and the user's progress. */
export type SidebarPage =
  | 'home'
  | 'nearest'
  | 'filters'
  | 'stats'
  | 'edits'
  | 'data'
  | 'legend'
  | 'licences'
  | 'privacy'
  | 'about';

/**
 * Whether the home page lists the pages besides its shortcuts (Valikko). Escape, a click on
 * the map and closing the sidebar close the list. Opening a page from it leaves it open, so
 * that Back returns to its row.
 */
export const menuOpen = signal(false);

/** The page the sidebar shows. It stays while the sidebar is closed, and a reload keeps it. */
export const sidebarPage = signal<SidebarPage>('home');

/**
 * Moves the map to a playground, which opens, or to a municipality. On a phone, the sheet
 * closes to show a municipality, as the page or the results that chose it may cover the map.
 * ☰ brings them back.
 */
export function goTo(target: MapTarget): void {
  placing.value = undefined;
  mapTarget.value = target;
  if (wide.peek() || 'playground' in target) return;
  sidebarOpen.value = false;
  // The focus mustn't stay in the closed sheet.
  setTimeout(focusMap);
}

/** Closes the open playground, or stops adding one, and returns the focus to the map. */
export function closeDetails(): void {
  selectedId.value = undefined;
  placing.value = undefined;
  focusMap();
}

export function focusMap(): void {
  document.querySelector<HTMLElement>('.maplibregl-canvas')?.focus({ preventScroll: true });
}

/** Starts adding a playground, whose form the panel shows. */
export function startAdding(): void {
  selectedId.value = undefined;
  placing.value = 'add';
}
