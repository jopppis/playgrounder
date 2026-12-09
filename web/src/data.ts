// The published playground file, /data/playgrounds.<hash>.json. docs/data.md describes it.

export type Source = 'osm' | 'municipality' | 'manual';

/** The features a playground can have, in the order the app lists them. */
export const FEATURES = [
  'slide',
  'swings',
  'sandpit',
  'climbing',
  'toddler',
  'fenced',
  'toilets',
  'accessible',
] as const;
export type Feature = (typeof FEATURES)[number];

export interface PlaygroundProperties {
  /** Left out when the playground has no name. */
  name?: string;
  /** The municipality's code, a key into PlaygroundData.municipalities. */
  municipality: string;
  source: Source;
  /** Left out when unknown. */
  supervised?: boolean;
  /** Left out when empty. A newer file may hold features this app doesn't know. */
  features?: string[];
  /** The master rev. Local edits compare it with their baseRev. */
  rev: number;
}

export interface Point {
  type: 'Point';
  /** Longitude and latitude. */
  coordinates: [number, number];
}

export interface Playground {
  type: 'Feature';
  id: number;
  geometry: Point;
  properties: PlaygroundProperties;
}

export interface Municipality {
  fi: string;
  sv: string;
  /** [west, south, east, north] */
  bbox: [number, number, number, number];
}

export interface PlaygroundData {
  type: 'FeatureCollection';
  features: Playground[];
  /** Every municipality, by code. */
  municipalities: Record<string, Municipality>;
}

export async function loadPlaygrounds(url: string): Promise<PlaygroundData> {
  // The name has the content's hash, so the browser may keep the file.
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return parsePlaygrounds(await response.json(), url);
}

/** Checks the file's outline. pg build checks the rest before publishing it. */
export function parsePlaygrounds(json: unknown, url: string): PlaygroundData {
  const data = json as Partial<PlaygroundData> | null;
  if (
    data?.type !== 'FeatureCollection' ||
    !Array.isArray(data.features) ||
    typeof data.municipalities !== 'object' ||
    data.municipalities === null
  ) {
    throw new Error(`${url} is not a playground file`);
  }
  return data as PlaygroundData;
}
