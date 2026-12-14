// A playground in another map app: its point, or for Google Maps a search for its name. No
// directions. Each device lists the apps it can open, and the first is its own:
//
// - Apple devices (iPhone, iPad, Mac): Apple Maps, then Google Maps.
// - Android: Google Maps, then a geo: link, which opens the user's default map app. Android
//   documents geo:lat,lon?q=lat,lon(label) as a pin with a label; geo:lat,lon alone only
//   centres the map.
// - Elsewhere: Google Maps.
//
// OpenStreetMap, where most of the data comes from, is last on every device.
//
// The links, as 0.x had them:
//
// - Apple Maps: the map centred on the point, ?ll=lat,lon, which every version opens.
// - Google Maps: a named playground searches for its name near its point, to find the place's
//   page with photos and reviews. An unnamed one has its point marked.
//   https://developers.google.com/maps/documentation/urls/get-started
// - OpenStreetMap: the point marked. Its search finds few playgrounds by name.

type Point = [lon: number, lat: number];

/** How far in OpenStreetMap shows the playground. */
const OSM_ZOOM = 18;

export type MapApp = 'apple' | 'google' | 'geo' | 'osm';

/** The map apps a device lists, its own first. An iPad reports itself as a Mac. */
export function mapApps(userAgent: string): MapApp[] {
  if (/iPhone|iPad|iPod|Macintosh/.test(userAgent)) return ['apple', 'google', 'osm'];
  if (/Android/.test(userAgent)) return ['google', 'geo', 'osm'];
  return ['google', 'osm'];
}

/** The app the user chose, if the device lists it, or else the device's own. */
export function chosenMapApp(saved: unknown, apps: MapApp[]): MapApp {
  return apps.find((app) => app === saved) ?? (apps[0] as MapApp);
}

/** The link that opens a playground in a map app. */
export function mapAppLink(app: MapApp, name: string | undefined, [lon, lat]: Point): string {
  const point = `${lat},${lon}`;
  switch (app) {
    case 'apple':
      return `https://maps.apple.com/?${query({ ll: point })}`;
    case 'google':
      return `https://www.google.com/maps/search/?${query({ api: '1', query: name ? `${name} near ${point}` : point })}`;
    case 'geo':
      return `geo:${point}?q=${point}${name ? `(${geoLabel(name)})` : ''}`;
    case 'osm':
      return `https://www.openstreetmap.org/?${query({ mlat: `${lat}`, mlon: `${lon}` })}#map=${OSM_ZOOM}/${lat}/${lon}`;
  }
}

function query(params: Record<string, string>): string {
  return new URLSearchParams(params).toString();
}

/** A label inside geo:…?q=lat,lon(label), where brackets would end it early. */
function geoLabel(name: string): string {
  return encodeURIComponent(name).replaceAll('(', '%28').replaceAll(')', '%29');
}
