// The UI's strings in Finnish and English. TypeScript checks that both have the same keys.

export type Lang = 'fi' | 'en';

const fi = {
  loadFailed: 'Kartan tietoja ei saatu ladattua. Yritä myöhemmin uudelleen.',
  base: 'Taustakartta',
  'base.map': 'Kartta',
  'base.aerial': 'Ilmakuva',
};

export type Key = keyof typeof fi;

const en: Record<Key, string> = {
  loadFailed: 'The map data could not be loaded. Try again later.',
  base: 'Base map',
  'base.map': 'Map',
  'base.aerial': 'Aerial',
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

const STRINGS: Record<Lang, Record<Key, string>> = { fi, en };
const MAPLIBRE: Record<Lang, Record<string, string>> = { fi: maplibreFi, en: {} };

/** The UI language. Finnish until the language setting (plan step 24). */
export const lang: Lang = 'fi';

export function t(key: Key): string {
  return STRINGS[lang][key];
}

/** The `locale` option for MapLibre. */
export function maplibreLocale(): Record<string, string> {
  return MAPLIBRE[lang];
}
