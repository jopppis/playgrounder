// Directions to a playground in another map app. Each device lists the apps it can open, and
// the first is its own:
//
// - Apple devices (iPhone, iPad, Mac): Apple Maps, then Google Maps.
// - Android: Google Maps, then a geo: link, which opens the user's default map app. Android
//   documents geo:lat,lon?q=lat,lon(label) as a pin with a label. It has no directions.
// - Elsewhere: Google Maps.
//
// OpenStreetMap, where most of the data comes from, is last on every device.
//
// The links, as their makers document them on 2026-12-14:
//
// - Apple Maps: https://maps.apple.com/directions?destination=lat,lon, Apple's unified Maps URLs,
//   in iOS 18.4, macOS 15.4 and later.
//   https://developer.apple.com/documentation/mapkit/unified-map-urls
// - Google Maps: a named playground searches for its name near its point, as 0.x did, to find
//   the place's page with photos, reviews and directions. An unnamed one gets directions to its
//   point. https://developers.google.com/maps/documentation/urls/get-started
// - OpenStreetMap: directions?to=lat,lon, which its directions page reads, with the start left
//   for the user. https://github.com/openstreetmap/openstreetmap-website, in
//   app/assets/javascripts/index_modules/directions.js.

type Point = [lon: number, lat: number];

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
      return `https://maps.apple.com/directions?${query({ destination: point })}`;
    case 'google':
      return name
        ? `https://www.google.com/maps/search/?${query({ api: '1', query: `${name} near ${point}` })}`
        : `https://www.google.com/maps/dir/?${query({ api: '1', destination: point })}`;
    case 'geo':
      return `geo:${point}?q=${point}${name ? `(${geoLabel(name)})` : ''}`;
    case 'osm':
      return `https://www.openstreetmap.org/directions?${query({ to: point })}`;
  }
}

function query(params: Record<string, string>): string {
  return new URLSearchParams(params).toString();
}

/** A label inside geo:…?q=lat,lon(label), where brackets would end it early. */
function geoLabel(name: string): string {
  return encodeURIComponent(name).replaceAll('(', '%28').replaceAll(')', '%29');
}
