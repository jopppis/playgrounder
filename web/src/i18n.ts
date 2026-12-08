// The UI's strings in Finnish and English. TypeScript checks that both have the same keys.
// A string that depends on a number is a function.

export type Lang = 'fi' | 'en';

/** The UI language. Finnish until the language setting (plan step 24). */
export const lang: Lang = 'fi';

const fi = {
  loadFailed: 'Kartan tietoja ei saatu ladattua. Yritä myöhemmin uudelleen.',
  base: 'Taustakartta',
  'base.map': 'Kartta',
  'base.aerial': 'Ilmakuva',
  playgroundCount: (n: number) =>
    `${formatNumber(n)} ${n === 1 ? 'leikkipaikka' : 'leikkipaikkaa'}`,
};

type Strings = typeof fi;

const en: Strings = {
  loadFailed: 'The map data could not be loaded. Try again later.',
  base: 'Base map',
  'base.map': 'Map',
  'base.aerial': 'Aerial',
  playgroundCount: (n) => `${formatNumber(n)} ${n === 1 ? 'playground' : 'playgrounds'}`,
};

// MapLibre's own controls. It falls back to its English strings for keys left out.
const maplibreFi: Record<string, string> = {
  'AttributionControl.ToggleAttribution': 'Näytä tai piilota lähteet',
  'GeolocateControl.FindMyLocation': 'Näytä sijaintini',
  'GeolocateControl.LocationNotAvailable': 'Sijainti ei ole saatavilla',
  'Map.Title': 'Kartta',
  'NavigationControl.ZoomIn': 'Lähennä',
  'NavigationControl.ZoomOut': 'Loitonna',
};

const STRINGS: Record<Lang, Strings> = { fi, en };
const MAPLIBRE: Record<Lang, Record<string, string>> = { fi: maplibreFi, en: {} };

export function t<K extends keyof Strings>(key: K): Strings[K] {
  return STRINGS[lang][key];
}

/** The `locale` option for MapLibre. */
export function maplibreLocale(): Record<string, string> {
  return MAPLIBRE[lang];
}

function formatNumber(n: number): string {
  return n.toLocaleString(lang);
}
