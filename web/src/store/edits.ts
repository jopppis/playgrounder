// Changes to the playground data made in this browser (plan step 23): playgrounds the user
// added, moved, changed or deleted. They show only here until the user exports them as a
// changes file, which `pg apply-changes` merges into the master data. docs/data.md describes
// the edits and the file.
//
// A playground has at most one edit, which holds all of the user's changes to it. An edit to
// a published playground records the rev it started from, so that the merge can tell whether
// the playground changed meanwhile.

import type { Playground, PlaygroundData, Point } from '../data';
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
  features?: string[];
}

export type Field = keyof Patch;
/** The fields in the order the app lists them. */
export const FIELDS: readonly Field[] = ['geometry', 'name', 'supervised', 'features'];

export interface Edit {
  playgroundId: number;
  op: Op;
  /** The rev of the published playground the edit started from, or 0 for an added one. */
  baseRev: number;
  patch: Patch;
  /** When the edit last changed, as an ISO 8601 time in UTC. */
  updatedAt: string;
}

/** What the user sets on a playground. */
export interface Fields {
  coordinates: [number, number];
  /** Left out when the playground has no name. */
  name?: string;
  /** Left out when unknown. */
  supervised?: boolean;
  /** Sorted. */
  features: string[];
}

/** Playgrounds added in the browser get ids from here up (plan decision 6). */
export const FIRST_ADDED_ID = 1_000_000_000;

/** The longest name, counted as the name field's maxlength counts it. */
export const NAME_MAX_LENGTH = 120;

/** A random id for an added playground, from 1,000,000,000 to 9,999,999,999. */
export function newPlaygroundId(taken: (id: number) => boolean, random = Math.random): number {
  let id: number;
  do id = FIRST_ADDED_ID + Math.floor(random() * 9 * FIRST_ADDED_ID);
  while (taken(id));
  return id;
}

export function fieldsOf(playground: Playground): Fields {
  const { name, supervised, features = [] } = playground.properties;
  return {
    coordinates: playground.geometry.coordinates,
    ...(name !== undefined && { name }),
    ...(supervised !== undefined && { supervised }),
    features: [...features].sort(),
  };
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
  if (wanted.features.join() !== was.features.join()) patch.features = wanted.features;
  if (Object.keys(patch).length === 0) return undefined;
  const baseRev = published.properties.rev;
  return { playgroundId: published.id, op: 'update', baseRev, patch, updatedAt };
}

/** The edit that adds a playground. */
export function addEdit(playgroundId: number, wanted: Fields, updatedAt: string): Edit {
  const { name, supervised, features } = wanted;
  return {
    playgroundId,
    op: 'add',
    baseRev: 0,
    patch: {
      geometry: toPoint(wanted.coordinates),
      ...(name !== undefined && { name }),
      ...(supervised !== undefined && { supervised }),
      ...(features.length > 0 && { features }),
    },
    updatedAt,
  };
}

/** The edit that deletes a published playground. */
export function deleteEdit(published: Playground, updatedAt: string): Edit {
  const baseRev = published.properties.rev;
  return { playgroundId: published.id, op: 'delete', baseRev, patch: {}, updatedAt };
}

/**
 * Whether the published playgrounds have caught up with an edit, which can then go. An added
 * playground is in them. A deleted or changed one is gone from them, or has a rev above the
 * edit's baseRev: the edit was merged, or another change got there first, which the merge
 * would report as a conflict.
 */
export function isSettled(edit: Edit, published: Playground | undefined): boolean {
  if (edit.op === 'add') return published !== undefined;
  return published === undefined || published.properties.rev > edit.baseRev;
}

/** The edits the published playgrounds haven't caught up with, the newest first. */
export function pendingEdits(
  edits: Iterable<Edit>,
  published: ReadonlyMap<number, Playground>,
): Edit[] {
  return [...edits]
    .filter((edit) => !isSettled(edit, published.get(edit.playgroundId)))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** The fields an update changes, in the order the app lists them. */
export function changedFields(edit: Edit): Field[] {
  return FIELDS.filter((field) => field in edit.patch);
}

/**
 * The playgrounds as this browser shows them: the published ones with the user's edits, and
 * the added ones at the end. Settled edits are left out.
 */
export function applyEdits(data: PlaygroundData, edits: ReadonlyMap<number, Edit>): Playground[] {
  if (edits.size === 0) return data.features;
  const features: Playground[] = [];
  const published = new Set<number>();
  for (const playground of data.features) {
    const edit = edits.get(playground.id);
    if (!edit) {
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
  const { name, supervised, features, ...rest } = playground.properties;
  const next = {
    name: patch.name === undefined ? name : (patch.name ?? undefined),
    supervised: patch.supervised === undefined ? supervised : (patch.supervised ?? undefined),
    features: patch.features ?? features,
  };
  return {
    ...playground,
    geometry: patch.geometry ?? playground.geometry,
    properties: {
      ...rest,
      ...(next.name !== undefined && { name: next.name }),
      ...(next.supervised !== undefined && { supervised: next.supervised }),
      ...(next.features && next.features.length > 0 && { features: next.features }),
    },
  };
}

function added(edit: Edit, published: readonly Playground[]): Playground {
  const { geometry, name, supervised, features } = edit.patch;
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
      ...(features && features.length > 0 && { features }),
      rev: 0,
    },
  };
}

export const CHANGES_FORMAT = 'playgrounder-changes';
/** Goes up only for a change that older versions of pg apply-changes can't read. */
export const CHANGES_VERSION = 1;

export interface ChangeFeature {
  type: 'Feature';
  id: number;
  /** Where the playground is after the change. */
  geometry: Point;
  properties: Omit<Edit, 'playgroundId'>;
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
 * playgrounder-changes-2026-12-09.json. The content is GeoJSON, but GitHub issues take .json
 * files and not .geojson ones.
 */
export function changesName(day: string): string {
  return `${CHANGES_FORMAT}-${day}.json`;
}

/** Users send their changes files as attachments to new issues in the app's repository. */
const NEW_ISSUE = 'https://github.com/jopppis/playgrounder/issues/new';

/** A link to a new issue with this title and text filled in. */
export function newIssueUrl(title: string, body: string): string {
  return `${NEW_ISSUE}?${new URLSearchParams({ title, body })}`;
}
