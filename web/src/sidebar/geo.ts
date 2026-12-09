/** Longitude and latitude, as in GeoJSON. */
export type LonLat = readonly [number, number];

const KM_PER_DEGREE = 111.195;

/** The distance between two points in kilometres. Close enough at Finland's scale. */
export function distance(a: LonLat, b: LonLat): number {
  const x = (b[0] - a[0]) * Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  const y = b[1] - a[1];
  return Math.hypot(x, y) * KM_PER_DEGREE;
}
