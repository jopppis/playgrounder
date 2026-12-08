// The UI's strings in Finnish and English. TypeScript checks that both have the same keys.
// A string that depends on a number or a date is a function.

export type Lang = 'fi' | 'en';

/** The UI language. Finnish until the language setting (plan step 24). */
export const lang: Lang = 'fi';

/** The locale for numbers, dates and lists. British English writes dates day first. */
const LOCALES: Record<Lang, string> = { fi: 'fi-FI', en: 'en-GB' };

const fi = {
  loadFailed: 'Kartan tietoja ei saatu ladattua. Yritä myöhemmin uudelleen.',
  base: 'Taustakartta',
  'base.map': 'Kartta',
  'base.aerial': 'Ilmakuva',
  playgroundCount: (n: number) =>
    `${formatNumber(n)} ${n === 1 ? 'leikkipaikka' : 'leikkipaikkaa'}`,

  details: 'Leikkipaikan tiedot',
  close: 'Sulje',
  loading: 'Ladataan…',
  unnamed: 'Nimetön leikkipaikka',
  notFound: 'Leikkipaikkaa ei löydy',
  notFoundText: 'Sitä ei ole kartalla. Se on ehkä poistettu.',
  'supervised.yes': 'Ohjattua toimintaa',
  'supervised.no': 'Ei ohjattua toimintaa',
  'feature.slide': 'Liukumäki',
  'feature.swings': 'Keinut',
  'feature.sandpit': 'Hiekkalaatikko',
  'feature.climbing': 'Kiipeilyteline',
  'feature.toddler': 'Pienten lasten välineet',
  'feature.fenced': 'Aidattu',
  'feature.toilets': 'WC',
  'feature.accessible': 'Esteetön',
  'source.osm': 'Lähde: OpenStreetMap',
  'source.municipality': 'Lähde: kunnan avoin data',
  'source.manual': 'Lähde: käyttäjän lisäämä',

  visited: 'Vierailtu',
  rating: 'Oma arvio',
  stars: (n: number) => (n === 1 ? '1 tähti' : `${n} tähteä`),
  removeRating: 'Poista arvio',
  visitDates: 'Käyntipäivät',
  removeDate: (day: string) => `Poista ${formatDate(day)}`,
  visitDate: 'Käyntipäivä',
  addVisit: 'Lisää käynti',
  note: 'Muistiinpano',
  removeVisitTitle: 'Poistetaanko vierailu?',
  // Tämä poistaa 3 käyntipäivää, arviosi ja muistiinpanosi.
  removeVisitText: (dates: string[], rating: boolean, note: boolean) =>
    `Tämä poistaa ${formatList([
      dates.length === 1
        ? `käyntipäivän ${formatDate(dates[0] ?? '')}`
        : `${dates.length} käyntipäivää`,
      ...(rating ? ['arviosi'] : []),
      ...(note ? ['muistiinpanosi'] : []),
    ])}.`,
  remove: 'Poista',
  cancel: 'Peruuta',
  storageFailed: 'Muutoksia ei voitu tallentaa. Ne katoavat, kun suljet sivun.',
  'map.apple': 'Näytä Apple Kartoissa',
  'map.geo': 'Näytä karttasovelluksessa',
  'map.google': 'Näytä Google Mapsissa',
  'map.search': 'Hae Google Mapsista',
  'map.osm': 'Näytä OpenStreetMapissa',
};

type Strings = typeof fi;

const en: Strings = {
  loadFailed: 'The map data could not be loaded. Try again later.',
  base: 'Base map',
  'base.map': 'Map',
  'base.aerial': 'Aerial',
  playgroundCount: (n) => `${formatNumber(n)} ${n === 1 ? 'playground' : 'playgrounds'}`,

  details: 'Playground details',
  close: 'Close',
  loading: 'Loading…',
  unnamed: 'Unnamed playground',
  notFound: 'Playground not found',
  notFoundText: 'It is not on the map. It may have been removed.',
  'supervised.yes': 'Supervised activities',
  'supervised.no': 'No supervised activities',
  'feature.slide': 'Slide',
  'feature.swings': 'Swings',
  'feature.sandpit': 'Sandpit',
  'feature.climbing': 'Climbing frame',
  'feature.toddler': 'Toddler equipment',
  'feature.fenced': 'Fenced',
  'feature.toilets': 'Toilets',
  'feature.accessible': 'Accessible',
  'source.osm': 'Source: OpenStreetMap',
  'source.municipality': 'Source: municipal open data',
  'source.manual': 'Source: added by a user',

  visited: 'Visited',
  rating: 'Your rating',
  stars: (n) => (n === 1 ? '1 star' : `${n} stars`),
  removeRating: 'Remove rating',
  visitDates: 'Visit dates',
  removeDate: (day) => `Remove ${formatDate(day)}`,
  visitDate: 'Visit date',
  addVisit: 'Add visit',
  note: 'Note',
  removeVisitTitle: 'Remove the visit?',
  removeVisitText: (dates, rating, note) =>
    `This removes ${formatList([
      dates.length === 1
        ? `the visit date ${formatDate(dates[0] ?? '')}`
        : `${dates.length} visit dates`,
      ...(rating ? ['your rating'] : []),
      ...(note ? ['your note'] : []),
    ])}.`,
  remove: 'Remove',
  cancel: 'Cancel',
  storageFailed: 'Your changes could not be saved. They will be lost when you close the page.',
  'map.apple': 'Show in Apple Maps',
  'map.geo': 'Show in map app',
  'map.google': 'Show in Google Maps',
  'map.search': 'Search Google Maps',
  'map.osm': 'Show in OpenStreetMap',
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

/** A day as YYYY-MM-DD, written as 3.6.2026 in Finnish and 3 Jun 2026 in English. */
export function formatDate(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(LOCALES[lang], {
    dateStyle: 'medium',
    timeZone: 'UTC',
  });
}

function formatNumber(n: number): string {
  return n.toLocaleString(LOCALES[lang]);
}

function formatList(items: string[]): string {
  return new Intl.ListFormat(LOCALES[lang], { type: 'conjunction' }).format(items);
}
