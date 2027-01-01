import { afterEach, describe, expect, it } from 'vitest';
import { browserLang, formatDate, lang, siteName, t } from './i18n';

afterEach(() => {
  lang.value = 'fi';
});

describe('browserLang', () => {
  it('takes the first of Finnish and English that the browser lists', () => {
    expect(browserLang(['fi-FI', 'en-US'])).toBe('fi');
    expect(browserLang(['sv-FI', 'en-GB', 'fi'])).toBe('en');
    expect(browserLang(['de-DE', 'FI'])).toBe('fi');
  });

  it('is English when the browser lists neither', () => {
    expect(browserLang(['de-DE', 'sv'])).toBe('en');
    expect(browserLang([])).toBe('en');
  });
});

describe('onMap', () => {
  it('groups thousands and says one playground', () => {
    lang.value = 'fi';
    const onMap = t('onMap');
    expect(onMap(6688, 6688)).toBe('Kartalla 6 688 leikkipaikkaa');
    expect(onMap(1, 1)).toBe('Kartalla 1 leikkipaikka');
    expect(onMap(0, 0)).toBe('Kartalla 0 leikkipaikkaa');
    expect(onMap(12, 6688)).toBe('Kartalla 12 / 6 688 leikkipaikkaa');
  });

  it('follows the language', () => {
    lang.value = 'en';
    expect(t('onMap')(6688, 6688)).toBe('6,688 playgrounds on the map');
    expect(t('range')(1001, 1020, 6400)).toBe('1,001–1,020 of 6,400');
    expect(t('distance')(1.24)).toBe('1.2 km');
    expect(t('onMap')(1, 1)).toBe('1 playground on the map');
    expect(formatDate('2026-06-03')).toBe('3 Jun 2026');
    lang.value = 'fi';
    expect(formatDate('2026-06-03')).toBe('3.6.2026');
  });
});

describe('distance', () => {
  it('gives metres to the nearest 10 below 1 km, and one decimal below 10 km', () => {
    lang.value = 'fi';
    const distance = t('distance');
    expect(distance(0.004)).toBe('0 m');
    expect(distance(0.347)).toBe('350 m');
    expect(distance(0.996)).toBe('1,0 km');
    expect(distance(1.24)).toBe('1,2 km');
    expect(distance(15.4)).toBe('15 km');
    expect(distance(1234.5).replace(/\s/g, ' ')).toBe('1 235 km');
  });
});

describe('siteName', () => {
  it('names the review sites it knows, and otherwise gives the host', () => {
    expect(siteName('pientenhelsinki', 'https://www.pientenhelsinki.fi/a/')).toBe(
      'Pienten Helsinki',
    );
    expect(siteName('pientensuomi', 'https://pientensuomi.fi/kohde/a')).toBe('Pienten Suomi');
    expect(siteName('sandis', 'https://www.sandis.co/location/1/a')).toBe('Sandis');
    expect(siteName('uusi', 'https://uusi.example.fi/a/')).toBe('uusi.example.fi');
    expect(siteName('uusi', 'not a url')).toBe('uusi');
    expect(siteName('toString', 'https://x.fi/')).toBe('x.fi');
  });
});
