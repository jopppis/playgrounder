// /data/manifest.json names the current data and base map files. docs/data.md describes it.

export const MANIFEST_URL = '/data/manifest.json';
// The manifest format this app reads. pg raises it only for changes older apps can't read.
export const MANIFEST_FORMAT = 1;

export interface Basemap {
  /** The Protomaps build date, such as 2026-12-08. */
  date: string;
  /** The tile schema version, such as 4.15.2. */
  version: string;
  /** Paths of the PMTiles archives: the whole world to zoom 8, Finland to zoom 15. */
  world: string;
  finland: string;
  /** The glyphs URL template, with {fontstack} and {range}. */
  glyphs: string;
  /** The sprite folder. A flavour such as /light goes after it. */
  sprite: string;
}

export interface Manifest {
  format: number;
  playgrounds?: { url: string; count: number; updatedAt: string };
  basemap?: Basemap;
}

export async function loadManifest(): Promise<Manifest> {
  const response = await fetch(MANIFEST_URL, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${MANIFEST_URL}: HTTP ${response.status}`);
  const manifest = (await response.json()) as Manifest;
  if (manifest.format !== MANIFEST_FORMAT) {
    throw new Error(`${MANIFEST_URL} has format ${manifest.format}, expected ${MANIFEST_FORMAT}`);
  }
  return manifest;
}
