// Changes to the playground data made in this browser: playgrounds the user
// added, moved, changed or deleted. They show only here until the user exports them as a
// changes file, which `pg apply-changes` merges into the master data. docs/data.md describes
// the edits and the file.
//
// A playground has at most one edit, which holds all of the user's changes to it. An edit to
// a published playground records the rev it started from, so that the merge can tell whether
// the playground changed meanwhile.
//
// Discarding an edit leaves a tombstone, so a merge with an older copy, such as a backup or
// another device, doesn't bring it back.

import {
  type Playground,
  type PlaygroundData,
  type Point,
  type ReviewLink,
  reviewLink,
} from '../data';
import { nearest } from '../sidebar/stats';

export type Op = 'add' | 'update' | 'delete';

/**
 * The fields an edit sets, named as in the master data. An update holds only the fields it
 * changes, where null removes a name or the supervised state. An add holds the new
 * playground's fields: always its geometry, and the others when set. A delete holds none.
 */
export interface Patch {
  geometry?: Point;
  name?: string | null;
  supervised?: boolean | null;
  /** The links to reviews on other sites that the edit adds and removes. */
  reviews?: ReviewChange;
}

/**
 * Review addresses as reviewLink stores them, each list sorted, and not both empty. Only the
 * difference is kept, so that a link pg reviews-sync adds meanwhile stays.
 */
export interface ReviewChange {
  add: string[];
  remove: string[];
}

export type Field = keyof Patch;
/** The fields in the order the app lists them. */
export const FIELDS: readonly Field[] = ['geometry', 'name', 'supervised', 'reviews'];

export interface Edit {
  playgroundId: number;
  op: Op;
  /** The rev of the published playground the edit started from, or 0 for an added one. */
  baseRev: number;
  patch: Patch;
  /** When the edit last changed, as an ISO 8601 time in UTC. */
  updatedAt: string;
  /**
   * A tombstone: the edit was discarded. It is then an update with an empty patch, which
   * versions of the app that don't know tombstones skip in a backup.
   */
  deleted?: true;
}

/** What the user sets on a playground. */
export interface Fields {
  coordinates: [number, number];
  /** Left out when the playground has no name. */
  name?: string;
  /** Left out when unknown. */
  supervised?: boolean;
  /** The addresses of its reviews on other sites, sorted. Left out when there are none. */
  reviews?: string[];
}

/** Playgrounds added in the browser get ids from here up. */
export const FIRST_ADDED_ID = 1_000_000_000;

/**
 * The longest name, counted as the name field's maxlength counts it. pg cuts names to the same
 * length (NAME_MAX_LENGTH in tools/src/pgtools/schema.py).
 */
export const NAME_MAX_LENGTH = 120;

/** A random id for an added playground, from 1,000,000,000 to 9,999,999,999. */
export function newPlaygroundId(taken: (id: number) => boolean, random = Math.random): number {
  let id: number;
  do id = FIRST_ADDED_ID + Math.floor(random() * 9 * FIRST_ADDED_ID);
  while (taken(id));
  return id;
}

export function fieldsOf(playground: Playground): Fields {
  const { name, supervised } = playground.properties;
  const reviews = reviewUrls(playground.properties.reviews?.map((link) => link.url) ?? []);
  return {
    coordinates: playground.geometry.coordinates,
    ...(name !== undefined && { name }),
    ...(supervised !== undefined && { supervised }),
    ...(reviews.length > 0 && { reviews }),
  };
}

/** Review addresses as stored: each once, sorted, and only those on review sites. */
export function reviewUrls(texts: readonly string[]): string[] {
  const urls = texts.map((text) => reviewLink(text)?.url).filter((url) => url !== undefined);
  return [...new Set(urls)].sort();
}

/** The links to add and remove to get from one list of review addresses to another. */
function reviewChange(was: readonly string[], wanted: readonly string[]): ReviewChange | undefined {
  const before = new Set(reviewUrls(was));
  const after = new Set(reviewUrls(wanted));
  const add = [...after].filter((url) => !before.has(url));
  const remove = [...before].filter((url) => !after.has(url));
  return add.length > 0 || remove.length > 0 ? { add, remove } : undefined;
}

/** A name as the app stores it: trimmed and cut to NAME_MAX_LENGTH. Blank means none. */
export function cleanName(name: string): string | undefined {
  return name.trim().slice(0, NAME_MAX_LENGTH).trimEnd() || undefined;
}

/** A point with 6 decimals, about 10 cm, as in the published file. */
export function toPoint([lon, lat]: readonly [number, number]): Point {
  return { type: 'Point', coordinates: [round(lon), round(lat)] };
}

function round(degrees: number): number {
  return Math.round(degrees * 1e6) / 1e6;
}

/**
 * The edit that makes a published playground what the user wants, or undefined when it
 * already is. It starts from the playground's current rev.
 */
export function updateEdit(
  published: Playground,
  wanted: Fields,
  updatedAt: string,
): Edit | undefined {
  const was = fieldsOf(published);
  const point = toPoint(wanted.coordinates);
  const patch: Patch = {};
  const [lon, lat] = was.coordinates;
  if (point.coordinates[0] !== round(lon) || point.coordinates[1] !== round(lat)) {
    patch.geometry = point;
  }
  if (wanted.name !== was.name) patch.name = wanted.name ?? null;
  if (wanted.supervised !== was.supervised) patch.supervised = wanted.supervised ?? null;
  const reviews = reviewChange(was.reviews ?? [], wanted.reviews ?? []);
  if (reviews) patch.reviews = reviews;
  if (Object.keys(patch).length === 0) return undefined;
  const baseRev = published.properties.rev;
  return { playgroundId: published.id, op: 'update', baseRev, patch, updatedAt };
}

/** The edit that adds a playground. */
export function addEdit(playgroundId: number, wanted: Fields, updatedAt: string): Edit {
  const { name, supervised } = wanted;
  const reviews = reviewChange([], wanted.reviews ?? []);
  return {
    playgroundId,
    op: 'add',
    baseRev: 0,
    patch: {
      geometry: toPoint(wanted.coordinates),
      ...(name !== undefined && { name }),
      ...(supervised !== undefined && { supervised }),
      ...(reviews && { reviews }),
    },
    updatedAt,
  };
}

/** The edit that deletes a published playground. */
export function deleteEdit(published: Playground, updatedAt: string): Edit {
  const baseRev = published.properties.rev;
  return { playgroundId: published.id, op: 'delete', baseRev, patch: {}, updatedAt };
}

/** The tombstone of a discarded edit. */
export function editTombstone(playgroundId: number, baseRev: number, updatedAt: string): Edit {
  return { playgroundId, op: 'update', baseRev, patch: {}, updatedAt, deleted: true };
}

/**
 * Whether the published playgrounds have caught up with an edit, which can then go. An added
 * playground is in them. A deleted or changed one is gone from them, or has a rev above the
 * edit's baseRev: the edit was merged, or another change got there first, which the merge
 * would report as a conflict. A tombstone is never settled: it stays for good, as a visit's does.
 */
export function isSettled(edit: Edit, published: Playground | undefined): boolean {
  if (edit.deleted) return false;
  if (edit.op === 'add') return published !== undefined;
  return published === undefined || published.properties.rev > edit.baseRev;
}

/** Whether an edit changes what the app shows: it is neither discarded nor settled. */
export function isPending(edit: Edit, published: Playground | undefined): boolean {
  return !edit.deleted && !isSettled(edit, published);
}

/** The edits that are neither discarded nor settled, the newest first. */
export function pendingEdits(
  edits: Iterable<Edit>,
  published: ReadonlyMap<number, Playground>,
): Edit[] {
  return [...edits]
    .filter((edit) => isPending(edit, published.get(edit.playgroundId)))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** The fields an update changes, in the order the app lists them. */
export function changedFields(edit: Edit): Field[] {
  return FIELDS.filter((field) => field in edit.patch);
}

/**
 * The playgrounds as this browser shows them: the published ones with the user's edits, and
 * the added ones at the end. Settled and discarded edits are left out.
 */
export function applyEdits(data: PlaygroundData, edits: ReadonlyMap<number, Edit>): Playground[] {
  if (edits.size === 0) return data.features;
  const features: Playground[] = [];
  const published = new Set<number>();
  for (const playground of data.features) {
    const edit = edits.get(playground.id);
    if (!edit || edit.deleted) {
      features.push(playground);
      continue;
    }
    published.add(playground.id);
    if (isSettled(edit, playground)) features.push(playground);
    else if (edit.op === 'update') features.push(patched(playground, edit.patch));
    // A deleted one is left out.
  }
  for (const edit of edits.values()) {
    if (edit.op === 'add' && !published.has(edit.playgroundId)) {
      features.push(added(edit, data.features));
    }
  }
  return features;
}

function patched(playground: Playground, patch: Patch): Playground {
  const { name, supervised, reviews, ...rest } = playground.properties;
  const next = {
    name: patch.name === undefined ? name : (patch.name ?? undefined),
    supervised: patch.supervised === undefined ? supervised : (patch.supervised ?? undefined),
    reviews: patch.reviews === undefined ? reviews : changed(reviews ?? [], patch.reviews),
  };
  return {
    ...playground,
    geometry: patch.geometry ?? playground.geometry,
    properties: {
      ...rest,
      ...(next.name !== undefined && { name: next.name }),
      ...(next.supervised !== undefined && { supervised: next.supervised }),
      ...(next.reviews !== undefined && { reviews: next.reviews }),
    },
  };
}

/** The published links with a change applied. */
function changed(published: readonly ReviewLink[], change: ReviewChange): ReviewLink[] | undefined {
  const kept = published.map((link) => link.url).filter((url) => !change.remove.includes(url));
  return links(reviewUrls([...kept, ...change.add]));
}

/** Review links as the published file has them, sorted by site, then address. */
function links(urls: readonly string[]): ReviewLink[] | undefined {
  const found = urls.map(reviewLink).filter((link) => link !== undefined);
  found.sort((a, b) => a.site.localeCompare(b.site) || a.url.localeCompare(b.url));
  return found.length > 0 ? found : undefined;
}

function added(edit: Edit, published: readonly Playground[]): Playground {
  const { geometry, name, supervised } = edit.patch;
  const reviews = links(edit.patch.reviews?.add ?? []);
  // An add always has one: src/store/backup.ts checks it.
  const point = geometry as Point;
  return {
    type: 'Feature',
    id: edit.playgroundId,
    geometry: point,
    properties: {
      ...(typeof name === 'string' && { name }),
      // pg build takes it from the boundaries. Until then, the nearest playground's.
      municipality: nearest(published, point.coordinates)?.properties.municipality ?? '',
      source: 'manual',
      ...(typeof supervised === 'boolean' && { supervised }),
      rev: 0,
      ...(reviews && { reviews }),
    },
  };
}

export const CHANGES_FORMAT = 'playgrounder-changes';
/**
 * Goes up only for a change that older versions of pg apply-changes can't read. 2 added
 * reviews to the patch.
 */
export const CHANGES_VERSION = 2;

export interface ChangeFeature {
  type: 'Feature';
  id: number;
  /** Where the playground is after the change. */
  geometry: Point;
  properties: Omit<Edit, 'playgroundId' | 'deleted'>;
}

/** The changes file (docs/data.md): a GeoJSON FeatureCollection, the input of pg apply-changes. */
export interface ChangesFile {
  type: 'FeatureCollection';
  format: typeof CHANGES_FORMAT;
  version: number;
  exportedAt: string;
  features: ChangeFeature[];
}

/** The changes file of the pending edits, sorted by playground. */
export function makeChanges(
  edits: Iterable<Edit>,
  published: ReadonlyMap<number, Playground>,
  exportedAt: string,
): ChangesFile {
  const features = pendingEdits(edits, published)
    .sort((a, b) => a.playgroundId - b.playgroundId)
    .map(({ playgroundId, ...properties }): ChangeFeature => {
      const geometry = properties.patch.geometry ?? published.get(playgroundId)?.geometry;
      return { type: 'Feature', id: playgroundId, geometry: geometry as Point, properties };
    });
  return {
    type: 'FeatureCollection',
    format: CHANGES_FORMAT,
    version: CHANGES_VERSION,
    exportedAt,
    features,
  };
}

/**
 * leikkipuistokartta-changes-2026-12-09.json. The name is the site's; CHANGES_FORMAT inside stays.
 * The content is GeoJSON, but GitHub issues take .json files and not .geojson ones.
 */
export function changesName(day: string): string {
  return `leikkipuistokartta-changes-${day}.json`;
}

/** Users send their changes files as attachments to new issues in the app's repository. */
const NEW_ISSUE = 'https://github.com/jopppis/playgrounder/issues/new';

/**
 * A link to a new issue on the form for changes files, .github/ISSUE_TEMPLATE/changes.yml,
 * with this title. The form sets the label and says where to attach the file.
 */
export function newIssueUrl(title: string): string {
  return `${NEW_ISSUE}?${new URLSearchParams({ template: 'changes.yml', title })}`;
}
