// Cesium-independent geographic utilities, also used by Mapbox and unit tests.
const M_PER_DEG_LAT = 111_320
const toRad = (d: number) => (d * Math.PI) / 180

/** Normalize a heading to [0, 360). */
export function normalizeHeading(deg: number): number {
  return ((deg % 360) + 360) % 360
}

/** Move a longitude/latitude point by distance (m) along heading (degrees; north=0, east=90), using a local planar approximation. */
export function offsetLonLat(
  lon: number,
  lat: number,
  headingDeg: number,
  distance: number,
): { lon: number; lat: number } {
  const h = toRad(headingDeg)
  return {
    lat: lat + (Math.cos(h) * distance) / M_PER_DEG_LAT,
    lon: lon + (Math.sin(h) * distance) / (M_PER_DEG_LAT * Math.cos(toRad(lat))),
  }
}
