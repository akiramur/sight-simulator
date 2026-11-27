/** Mapbox building feature (footprint and height). */
export interface BuildingCandidate {
  geometry: { type: 'Polygon'; coordinates: number[][][] } | { type: 'MultiPolygon'; coordinates: number[][][][] }
  /** Roof height (m). */
  height: number
  /** Building base height (m), for elevated parts such as skybridges. */
  minHeight: number
}

/** Mercator coordinates in the same 0..1 units as Mapbox MercatorCoordinate (including z). */
export interface MercatorXYZ {
  x: number
  y: number
  z: number
}

const SAMPLES = 200

function inRing(lng: number, lat: number, ring: number[][]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function inPolygon(lng: number, lat: number, rings: number[][][]): boolean {
  if (!rings.length || !inRing(lng, lat, rings[0])) return false
  return !rings.slice(1).some((hole) => inRing(lng, lat, hole)) // Exclude holes (courtyards).
}

type BBox = [number, number, number, number] // minX, minY, maxX, maxY

function geometryBBox(g: BuildingCandidate['geometry']): BBox {
  const box: BBox = [Infinity, Infinity, -Infinity, -Infinity]
  const rings = g.type === 'Polygon' ? [g.coordinates[0]] : g.coordinates.map((p) => p[0])
  for (const ring of rings) {
    for (const [x, y] of ring ?? []) {
      if (x < box[0]) box[0] = x
      if (y < box[1]) box[1] = y
      if (x > box[2]) box[2] = x
      if (y > box[3]) box[3] = y
    }
  }
  return box
}

/** Check whether segment (x0,y0)-(x1,y1) intersects a bounding box (Liang-Barsky). */
function segmentHitsBBox(x0: number, y0: number, x1: number, y1: number, b: BBox): boolean {
  let t0 = 0
  let t1 = 1
  const dx = x1 - x0
  const dy = y1 - y0
  const p = [-dx, dx, -dy, dy]
  const q = [x0 - b[0], b[2] - x0, y0 - b[1], b[3] - y0]
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return false
    } else {
      const t = q[i] / p[i]
      if (p[i] < 0) t0 = Math.max(t0, t)
      else t1 = Math.min(t1, t)
      if (t0 > t1) return false
    }
  }
  return true
}

export function pointInBuilding(lng: number, lat: number, g: BuildingCandidate['geometry']): boolean {
  return g.type === 'Polygon'
    ? inPolygon(lng, lat, g.coordinates)
    : g.coordinates.some((rings) => inPolygon(lng, lat, rings))
}

/**
 * Trace the tapped line of sight (camera → ground hit) from above a building downward and return the first point inside a building.
 * A roof tap returns a point on the roof; a wall tap returns a point on the wall. Returns undefined if no building is hit.
 *
 * Mapbox click event lngLat is where the line of sight intersects the ground (height 0),
 * so it passes through 3D buildings and selects ground beyond them. Use this function to correct that.
 *
 * @param camera Camera position (Mercator coordinates).
 * @param ground Point where the line of sight hits ground (Mercator x, y).
 * @param metersPerUnit Meters per Mercator unit (= 1 / meterInMercatorCoordinateUnits).
 * @param unproject Convert Mercator x, y to [lng, lat].
 */
export function pickBuildingPoint(
  camera: MercatorXYZ,
  ground: { x: number; y: number },
  metersPerUnit: number,
  candidates: BuildingCandidate[],
  unproject: (x: number, y: number) => [number, number],
): { lng: number; lat: number; altitude: number; footprint: BuildingCandidate['geometry'] } | undefined {
  const camAlt = camera.z * metersPerUnit
  let best: { lng: number; lat: number; altitude: number; footprint: BuildingCandidate['geometry'] } | undefined
  // Line segment of the view ray seen from above. Skip height sampling for buildings it does not overlap; there may be thousands.
  const [cx, cy] = unproject(camera.x, camera.y)
  const [gx, gy] = unproject(ground.x, ground.y)

  for (const c of candidates) {
    if (!segmentHitsBBox(cx, cy, gx, gy, geometryBBox(c.geometry))) continue
    const top = Math.min(c.height, camAlt)
    if (!(top > c.minHeight)) continue
    for (let i = 0; i <= SAMPLES; i++) {
      const alt = top - ((top - c.minHeight) * i) / SAMPLES
    const s = (camAlt - alt) / camAlt // Progress from camera (0) to ground (1).
      const [lng, lat] = unproject(
        camera.x + (ground.x - camera.x) * s,
        camera.y + (ground.y - camera.y) * s,
      )
      if (pointInBuilding(lng, lat, c.geometry)) {
      // Prefer the hit closest to the camera (the highest one).
        if (!best || alt > best.altitude) best = { lng, lat, altitude: alt, footprint: c.geometry }
        break
      }
    }
  }
  return best
}

/** Height (m) of the tallest building containing the point, or undefined if there is none. */
export function buildingHeightAt(lng: number, lat: number, candidates: BuildingCandidate[]): number | undefined {
  let best: number | undefined
  for (const c of candidates) {
    if (best !== undefined && c.height <= best) continue
    if (pointInBuilding(lng, lat, c.geometry)) best = c.height
  }
  return best
}
