// The app's glyph: the spring rider of the app icon (icons/app-icon.svg) in one colour, centred
// on a 24-unit grid. It keeps the icon's body, mane, handle and eye, two of its three spring
// coils and its base, and leaves out the saddle, which doesn't show at a marker's size. The map
// markers (map/markers.ts) draw it.

/** Filled shapes: the body and the mane. An outline of this width rounds their corners. */
export const GLYPH_SHAPES = [
  'M3.5 10.6C3.16 9.43 4.08 8.99 5.09 9.62C6.23 10.36 8.01 10.2 9.28 9.73C11.25 8.96 11.7 7.25 12.5 5.5C13.1 4.14 13.99 3.34 15.02 2.89L15.49 1.42Q16.72 1.79 17.3 2.93C18.66 3.53 19.73 4.75 20.46 6.24C20.92 7.4 19.93 8.44 18.82 8.06L16.99 7.62C17.26 9.99 17.37 12.01 16.19 13.55C15.5 14.51 14.64 14.88 13.57 14.97L9.18 15.36C6.19 15.38 4.21 13.16 3.5 10.6Z',
  'M14.54 2.22C13.42 3.03 12.62 4.12 12.12 5.24C11.92 5.73 11.78 6.16 11.64 6.6C12.72 6.62 13.43 5.9 13.7 4.86C13.98 3.94 14.28 3.26 14.54 2.22Z',
];
export const GLYPH_SHAPE_EDGE = 0.8;

/** Lines with round ends: the spring's coils and the base. */
export const GLYPH_LINES = [
  { d: 'M9.01 20.56 14.72 19.49', width: 1.2 },
  { d: 'M9.01 17.88 14.72 16.81', width: 1.2 },
  { d: 'M7.46 22.23h8.81', width: 1.55 },
];

/**
 * The handle: a bar across the neck, with a gap around it where the app icon has its outline.
 * Both are a little wider than in the icon, so they show at a marker's size.
 */
export const GLYPH_HANDLE = { d: 'M14.06 8.24 10.25 7.14', width: 1.3, gap: 2.6 };

/** The eye, a hole in the shape: its centre and radius. */
export const GLYPH_EYE = [17.01, 5.11, 0.77] as const;
