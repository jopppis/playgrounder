import { describe, expect, it } from 'vitest';
import { chosenMapApp, mapAppLink, mapApps } from './map-links';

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

describe('mapApps', () => {
  it('lists the device’s own app first, and OpenStreetMap last', () => {
    expect(mapApps(IPHONE)).toEqual(['apple', 'google', 'osm']);
    expect(mapApps(MAC)).toEqual(['apple', 'google', 'osm']);
    expect(mapApps(ANDROID)).toEqual(['google', 'geo', 'osm']);
    expect(mapApps(WINDOWS)).toEqual(['google', 'osm']);
  });
});

describe('chosenMapApp', () => {
  it('keeps a choice the device lists, and otherwise takes its own app', () => {
    expect(chosenMapApp('osm', mapApps(IPHONE))).toBe('osm');
    expect(chosenMapApp(undefined, mapApps(IPHONE))).toBe('apple');
    expect(chosenMapApp('apple', mapApps(ANDROID))).toBe('google');
    expect(chosenMapApp('geo', mapApps(WINDOWS))).toBe('google');
    expect(chosenMapApp(42, mapApps(WINDOWS))).toBe('google');
  });
});

describe('mapAppLink', () => {
  it('gives directions in Apple Maps', () => {
    expect(mapAppLink('apple', NAME, SOIHTU)).toBe(
      'https://maps.apple.com/directions?destination=60.254466%2C24.930758',
    );
  });

  it('searches Google Maps for a named playground, and gives directions to an unnamed one', () => {
    expect(mapAppLink('google', NAME, SOIHTU)).toBe(
      'https://www.google.com/maps/search/?api=1&query=Leikkipuisto+Soihtu+near+60.254466%2C24.930758',
    );
    expect(mapAppLink('google', undefined, SOIHTU)).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=60.254466%2C24.930758',
    );
  });

  it('gives Android a geo: link with a labelled pin', () => {
    expect(mapAppLink('geo', NAME, SOIHTU)).toBe(
      'geo:60.254466,24.930758?q=60.254466,24.930758(Leikkipuisto%20Soihtu)',
    );
    expect(mapAppLink('geo', 'Puisto (itä)', SOIHTU)).toBe(
      'geo:60.254466,24.930758?q=60.254466,24.930758(Puisto%20%28it%C3%A4%29)',
    );
    expect(mapAppLink('geo', undefined, SOIHTU)).toBe(
      'geo:60.254466,24.930758?q=60.254466,24.930758',
    );
  });

  it('gives directions in OpenStreetMap', () => {
    expect(mapAppLink('osm', NAME, SOIHTU)).toBe(
      'https://www.openstreetmap.org/directions?to=60.254466%2C24.930758',
    );
  });
});
