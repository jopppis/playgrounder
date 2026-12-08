import { describe, expect, it } from 'vitest';
import { formatHash, parseHash } from './hash';

describe('parseHash', () => {
  it('reads the view and the playground', () => {
    expect(parseHash('#14/60.17/24.94&p=123')).toEqual({
      view: { zoom: 14, lat: 60.17, lon: 24.94 },
      playground: 123,
    });
  });

  it('reads either part alone', () => {
    expect(parseHash('#5.5/64/26')).toEqual({ view: { zoom: 5.5, lat: 64, lon: 26 } });
    expect(parseHash('#p=7')).toEqual({ playground: 7 });
    expect(parseHash('')).toEqual({});
    expect(parseHash('#')).toEqual({});
  });

  it('reads negative coordinates', () => {
    expect(parseHash('#3/-33.9/-70.6').view).toEqual({ zoom: 3, lat: -33.9, lon: -70.6 });
  });

  it('leaves out what it does not understand', () => {
    for (const hash of [
      '#14/60.17',
      '#14/60.17/24.94/30',
      '#20/60.17/24.94',
      '#14/89/24.94',
      '#14/60.17/181',
      '#14/abc/24.94',
      '#14/60.17/1e3',
    ]) {
      expect(parseHash(hash), hash).toEqual({});
    }
    for (const hash of ['#p=0', '#p=-1', '#p=1.5', '#p=', '#p=abc', '#p=01', '#q=5']) {
      expect(parseHash(hash), hash).toEqual({});
    }
    expect(parseHash('#x=1&14/60.17/24.94&p=12&y')).toEqual({
      view: { zoom: 14, lat: 60.17, lon: 24.94 },
      playground: 12,
    });
  });

  it('reads ids of browser-added playgrounds', () => {
    expect(parseHash('#p=1234567890').playground).toBe(1234567890);
  });
});

describe('formatHash', () => {
  it('writes the view, then the playground', () => {
    expect(formatHash({ view: { zoom: 14, lat: 60.17, lon: 24.94 }, playground: 123 })).toBe(
      '#14/60.17/24.94&p=123',
    );
    expect(formatHash({ playground: 5 })).toBe('#p=5');
    expect(formatHash({})).toBe('');
  });

  it('rounds the centre more finely the further in it is zoomed', () => {
    const at = (zoom: number) =>
      formatHash({ view: { zoom, lat: 60.123456789, lon: 24.987654321 } });
    expect(at(4.123)).toBe('#4.12/60.12/24.99');
    expect(at(14)).toBe('#14/60.12346/24.98765');
    expect(at(19)).toBe('#19/60.1234568/24.9876543');
  });

  it('round-trips', () => {
    const state = { view: { zoom: 12.5, lat: 61.4981, lon: 23.761 }, playground: 42 };
    expect(parseHash(formatHash(state))).toEqual(state);
  });

  it('writes no negative zero', () => {
    expect(formatHash({ view: { zoom: 2, lat: -0.0001, lon: 0 } })).toBe('#2/0/0');
  });
});
