// Links that show a playground in other map apps, as 0.x had them: one to the device's own map
// app, and one to Google Maps on every device, since Android's default map app may be another.
// OpenStreetMap, where most of the data comes from, gets one on every device too.
//
// - Apple devices (iPhone, iPad, Mac): Apple Maps centred on the point.
// - Android: a geo: link, which opens the user's default map app. Android documents
//   geo:lat,lon?q=lat,lon(label) as a pin with a label; geo:lat,lon alone only centres the map.
// - Elsewhere: Google Maps, which has the point marked.
//
// The Google Maps link searches for the name near the point, as 0.x did, to find the place's
// page with photos and reviews. A playground without a name has only its point.
// https://developers.google.com/maps/documentation/urls/get-started
//
// The OpenStreetMap link marks the point. Its search finds few playgrounds by name.

type Point = [lon: number, lat: number];

export type MapLinkKind = 'apple' | 'geo' | 'google' | 'search' | 'osm';

/** How far in OpenStreetMap shows the playground. */
const OSM_ZOOM = 18;

/** iPhone and iPad have Apple Maps, and so does a Mac. An iPad reports itself as a Mac. */
export function ownMapApp(userAgent: string): 'apple' | 'geo' | 'google' {
  if (/iPhone|iPad|iPod|Macintosh/.test(userAgent)) return 'apple';
  if (/Android/.test(userAgent)) return 'geo';
  return 'google';
}

/**
 * The device's own map app, then Google Maps unless that is the same link, then OpenStreetMap.
 */
export function mapLinks(
  name: string | undefined,
  [lon, lat]: Point,
  userAgent = navigator.userAgent,
): { kind: MapLinkKind; href: string }[] {
  const point = `${lat},${lon}`;
  const googlePoint = `https://www.google.com/maps/search/?${query({ api: '1', query: point })}`;
  const own = ownMapApp(userAgent);
  const ownLink = {
    kind: own,
    href:
      own === 'apple'
        ? `https://maps.apple.com/?${query({ ll: point })}`
        : own === 'geo'
          ? `geo:${point}?q=${point}${name ? `(${geoLabel(name)})` : ''}`
          : googlePoint,
  };
  const googleLink = name
    ? {
        kind: 'search' as const,
        href: `https://www.google.com/maps/search/?${query({ api: '1', query: `${name} near ${point}` })}`,
      }
    : { kind: 'google' as const, href: googlePoint };
  const osmLink = {
    kind: 'osm' as const,
    href: `https://www.openstreetmap.org/?${query({ mlat: `${lat}`, mlon: `${lon}` })}#map=${OSM_ZOOM}/${lat}/${lon}`,
  };
  return [ownLink, ...(ownLink.href === googleLink.href ? [] : [googleLink]), osmLink];
}

function query(params: Record<string, string>): string {
  return new URLSearchParams(params).toString();
}

/** A label inside geo:…?q=lat,lon(label), where brackets would end it early. */
function geoLabel(name: string): string {
  return encodeURIComponent(name).replaceAll('(', '%28').replaceAll(')', '%29');
}
