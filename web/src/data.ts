// The published playground file, /data/playgrounds.<hash>.json. docs/data.md describes it.

export type Source = 'osm' | 'municipality' | 'manual';

export interface PlaygroundProperties {
  /** Left out when the playground has no name. */
  name?: string;
  /** The municipality's code, a key into PlaygroundData.municipalities. */
  municipality: string;
  source: Source;
  /** Left out when unknown. */
  supervised?: boolean;
  /** The master rev. Local edits compare it with their baseRev. */
  rev: number;
  /** Links to reviews of the playground on other sites. Left out when there are none. */
  reviews?: ReviewLink[];
}

/** A review of a playground on another site, which pg reviews-sync or a person linked. */
export interface ReviewLink {
  /** The site, such as tampereenleikkipaikat. src/i18n.ts names each one it knows. */
  site: string;
  url: string;
}

/**
 * The sites with reviews of playgrounds, and their hosts: REVIEW_SITES in
 * tools/src/pgtools/schema.py.
 */
export const REVIEW_SITES: Readonly<Record<string, string>> = {
  pientenhelsinki: 'www.pientenhelsinki.fi',
  pientensuomi: 'pientensuomi.fi',
  sandis: 'www.sandis.co',
  tampereenleikkipaikat: 'tampereenleikkipaikat.fi',
  turunseudunleikkipaikat: 'turunseudunleikkipaikat.fi',
};

/** The sites whose addresses end in a slash. Pienten Suomi's and Sandis's don't. */
const SLASHED = new Set(['pientenhelsinki', 'tampereenleikkipaikat', 'turunseudunleikkipaikat']);

/**
 * A review's link as stored, or undefined when the text isn't an address on a review site, as
 * review_url in tools/src/pgtools/schema.py has it: https only, the host with or without www,
 * no query or fragment, a trailing slash on the sites whose addresses have one and none on the
 * others, and the path percent-encoded with upper-case hex. fixtures/review-urls.json holds the
 * cases both run.
 */
export function reviewLink(text: string): ReviewLink | undefined {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return undefined;
  }
  const host = url.hostname.replace(/^www\./, '');
  const site = Object.keys(REVIEW_SITES).find(
    (key) => REVIEW_SITES[key]?.replace(/^www\./, '') === host,
  );
  if (url.protocol !== 'https:' || !site || url.port || url.username || url.password) {
    return undefined;
  }
  let path = url.pathname.replace(/%[0-9a-f]{2}/gi, (hex) => hex.toUpperCase()).replace(/\/+$/, '');
  if (SLASHED.has(site) || !path) path += '/';
  return { site, url: `https://${REVIEW_SITES[site]}${path}` };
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
