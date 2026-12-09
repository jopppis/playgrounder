import { afterEach, describe, expect, it } from 'vitest';
import { browserLang, formatDate, lang, t } from './i18n';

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
    expect(t('onMap')(1, 1)).toBe('1 playground on the map');
    expect(formatDate('2026-06-03')).toBe('3 Jun 2026');
    lang.value = 'fi';
    expect(formatDate('2026-06-03')).toBe('3.6.2026');
  });
});
