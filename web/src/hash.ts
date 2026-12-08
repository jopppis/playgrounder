// The URL hash holds the map view and the open playground: #14/60.17/24.94&p=123.
// Zoom, latitude and longitude come first, as in MapLibre's own hash. Either part can be missing.

export interface View {
  zoom: number;
  lat: number;
  lon: number;
}

export interface HashState {
  view?: View;
  /** The id of the open playground. */
  playground?: number;
}

/** The map's zoom range. The aerial imagery stops at zoom 18 and is scaled up past it. */
export const MIN_ZOOM = 0;
export const MAX_ZOOM = 19;

const NUMBER = String.raw`-?\d+(?:\.\d+)?`;
const VIEW = new RegExp(`^(${NUMBER})/(${NUMBER})/(${NUMBER})$`);

/** Reads a hash such as location.hash. Parts it doesn't understand are left out. */
export function parseHash(hash: string): HashState {
  const state: HashState = {};
  for (const part of hash.replace(/^#/, '').split('&')) {
    const view = VIEW.exec(part);
    if (view) {
      const [zoom, lat, lon] = view.slice(1).map(Number) as [number, number, number];
      if (zoom >= MIN_ZOOM && zoom <= MAX_ZOOM && Math.abs(lat) <= 85 && Math.abs(lon) <= 180) {
        state.view = { zoom, lat, lon };
      }
      continue;
    }
    const [key, value] = part.split('=');
    if (key === 'p' && value && /^[1-9]\d{0,14}$/.test(value)) state.playground = Number(value);
  }
  return state;
}

/** The hash for a state, with the leading #, or '' for an empty state. */
export function formatHash(state: HashState): string {
  const parts: string[] = [];
  if (state.view) {
    const { zoom, lat, lon } = state.view;
    // Enough decimals to place the centre to about a pixel, as MapLibre does.
    const decimals = Math.max(
      0,
      Math.ceil((zoom * Math.LN2 + Math.log(512 / 360 / 0.5)) / Math.LN10),
    );
    parts.push(`${round(zoom, 2)}/${round(lat, decimals)}/${round(lon, decimals)}`);
  }
  if (state.playground !== undefined) parts.push(`p=${state.playground}`);
  return parts.length ? `#${parts.join('&')}` : '';
}

function round(value: number, decimals: number): number {
  const m = 10 ** decimals;
  return Math.round(value * m) / m;
}
