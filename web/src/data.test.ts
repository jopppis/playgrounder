import { describe, expect, it } from 'vitest';
import fixture from '../e2e/fixtures/playgrounds.json';
import { parsePlaygrounds, reviewLink } from './data';

describe('parsePlaygrounds', () => {
  it('reads a playground file', () => {
    const data = parsePlaygrounds(fixture, 'fixture');
    expect(data.features.map((p) => p.id)).toEqual([1, 2, 3]);
    expect(data.municipalities['091']?.fi).toBe('Helsinki');
  });

  it('refuses anything else', () => {
    for (const json of [null, [], {}, { type: 'FeatureCollection', features: [] }]) {
      expect(() => parsePlaygrounds(json, 'x.json'), JSON.stringify(json)).toThrow(
        'x.json is not a playground file',
      );
    }
  });
});

// The same cases as test_review_url in tools/tests/test_schema.py.
describe('reviewLink', () => {
  it.each([
    [
      ' https://pientenhelsinki.fi/leikkipuisto-seppa#x ',
      { site: 'pientenhelsinki', url: 'https://www.pientenhelsinki.fi/leikkipuisto-seppa/' },
    ],
    [
      'https://www.tampereenleikkipaikat.fi/leikkipaikat/a/?b=1',
      {
        site: 'tampereenleikkipaikat',
        url: 'https://tampereenleikkipaikat.fi/leikkipaikat/a/?b=1',
      },
    ],
    [
      'https://sandis.co/location/1/a',
      { site: 'sandis', url: 'https://www.sandis.co/location/1/a' },
    ],
    [
      'https://TURUNSEUDUNLEIKKIPAIKAT.fi',
      { site: 'turunseudunleikkipaikat', url: 'https://turunseudunleikkipaikat.fi/' },
    ],
    ['http://www.sandis.co/location/1/a', undefined],
    ['https://example.com/a/', undefined],
    ['https://sandis.co.example.com/a', undefined],
    ['https://www.sandis.co:8443/a', undefined],
    ['javascript:alert(1)', undefined],
    ['', undefined],
  ])('%s', (text, link) => {
    expect(reviewLink(text)).toEqual(link);
  });
});
