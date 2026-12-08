import { describe, expect, it } from 'vitest';
import { mapLinks } from './map-links';

const SOIHTU: [number, number] = [24.930758, 60.254466];
const NAME = 'Leikkipuisto Soihtu';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
// iPadOS and macOS Safari send the same string.
const MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15';
const ANDROID =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36';
const WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36';

const APPLE = { kind: 'apple', href: 'https://maps.apple.com/?ll=60.254466%2C24.930758' };
const SEARCH = {
  kind: 'search',
  href: 'https://www.google.com/maps/search/?api=1&query=Leikkipuisto+Soihtu+near+60.254466%2C24.930758',
};
const GOOGLE = {
  kind: 'google',
  href: 'https://www.google.com/maps/search/?api=1&query=60.254466%2C24.930758',
};
const OSM = {
  kind: 'osm',
  href: 'https://www.openstreetmap.org/?mlat=60.254466&mlon=24.930758#map=18/60.254466/24.930758',
};

describe('mapLinks', () => {
  it('shows the point in Apple Maps on Apple devices, and searches Google Maps', () => {
    expect(mapLinks(NAME, SOIHTU, IPHONE)).toEqual([APPLE, SEARCH, OSM]);
    expect(mapLinks(NAME, SOIHTU, MAC)).toEqual([APPLE, SEARCH, OSM]);
    expect(mapLinks(undefined, SOIHTU, IPHONE)).toEqual([APPLE, GOOGLE, OSM]);
  });

  it('gives Android a geo: link with a labelled pin', () => {
    expect(mapLinks(NAME, SOIHTU, ANDROID)).toEqual([
      { kind: 'geo', href: 'geo:60.254466,24.930758?q=60.254466,24.930758(Leikkipuisto%20Soihtu)' },
      SEARCH,
      OSM,
    ]);
    expect(mapLinks('Puisto (itä)', SOIHTU, ANDROID)[0]?.href).toBe(
      'geo:60.254466,24.930758?q=60.254466,24.930758(Puisto%20%28it%C3%A4%29)',
    );
    expect(mapLinks(undefined, SOIHTU, ANDROID)).toEqual([
      { kind: 'geo', href: 'geo:60.254466,24.930758?q=60.254466,24.930758' },
      GOOGLE,
      OSM,
    ]);
  });

  it('uses Google Maps elsewhere, once for a playground without a name', () => {
    expect(mapLinks(NAME, SOIHTU, WINDOWS)).toEqual([GOOGLE, SEARCH, OSM]);
    expect(mapLinks(undefined, SOIHTU, WINDOWS)).toEqual([GOOGLE, OSM]);
  });
});
