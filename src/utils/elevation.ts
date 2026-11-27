// Convert floors to ellipsoid height (Cesium absolute Z). Pure Cesium-independent functions plus ground-height resolution.
import { EYE_OFFSET, FLOOR_HEIGHT, FLOOR_RANGE } from '../config'

export interface FloorOptions {
  floorHeight?: number // Floor-to-floor height (m).
  eyeOffset?: number // Eye height above the floor (m).
}

export function clampFloor(floor: number): number {
  return Math.min(FLOOR_RANGE.max, Math.max(FLOOR_RANGE.min, Math.round(floor)))
}

/**
 * Ellipsoid height (m) = ground ellipsoid height + (floor - 1) × floor height + eye offset.
 * The Nth-floor level is N-1 floor heights above ground; first-floor eye level is ground plus eye offset.
 */
export function floorToEllipsoidHeight(floor: number, groundEllipsoidHeight: number, opts: FloorOptions = {}): number {
  const { floorHeight = FLOOR_HEIGHT, eyeOffset = EYE_OFFSET } = opts
  return groundEllipsoidHeight + (clampFloor(floor) - 1) * floorHeight + eyeOffset
}

/** Inverse conversion: find the equivalent floor for a height and clamp it to the allowed range. */
export function heightToFloor(height: number, groundEllipsoidHeight: number, opts: FloorOptions = {}): number {
  const { floorHeight = FLOOR_HEIGHT, eyeOffset = EYE_OFFSET } = opts
  return clampFloor((height - groundEllipsoidHeight - eyeOffset) / floorHeight + 1)
}

/**
 * Keep the camera's ellipsoid height above the rendered terrain surface.
 * World Terrain can differ from the GSI DEM by several meters or more than 10m. At low floors, the camera may end up below the terrain
 * and show its underside, so use terrain height plus eye offset as a lower bound. Leave higher floors unchanged.
 * Return the input unchanged if the surface is unknown (no terrain or not sampled).
 */
export function liftAboveSurface(height: number, surface: number | undefined, eyeOffset = EYE_OFFSET): number {
  return surface === undefined ? height : Math.max(height, surface + eyeOffset)
}

export interface GroundResolution {
  /** Ellipsoid height (m). */
  height: number
  source: 'gsi+geoid' | 'terrain'
  note: string
}

export interface GroundDeps {
  fetchGsi: (lon: number, lat: number) => Promise<{ elevation: number; hsrc: string } | null>
  /** Geoid height (m), or null outside the covered area. */
  geoidAt: (lon: number, lat: number) => number | null
  /** World Terrain ellipsoid height, treated as 0 if unavailable. */
  terrainHeight?: (lon: number, lat: number) => Promise<number>
}

/**
 * Ground ellipsoid height = GSI DEM elevation + geoid height.
 * Fall back to World Terrain if the DEM is unavailable or the location is outside geoid coverage (up to about 6.5m difference in urban areas).
 */
export async function resolveGround(lon: number, lat: number, deps: GroundDeps): Promise<GroundResolution> {
  const geoid = deps.geoidAt(lon, lat)
  if (geoid !== null) {
    try {
      const gsi = await deps.fetchGsi(lon, lat)
      if (gsi) {
        return {
          height: gsi.elevation + geoid,
          source: 'gsi+geoid',
          note: `地理院DEM ${gsi.elevation.toFixed(1)}m + ジオイド ${geoid.toFixed(2)}m（${gsi.hsrc}）`,
        }
      }
    } catch (e) {
      console.warn('国土地理院 DEM の取得に失敗。World Terrain にフォールバック', e)
    }
  }
  const h = deps.terrainHeight ? await deps.terrainHeight(lon, lat) : 0
  const why = geoid === null ? 'ジオイド対象範囲外' : '地理院DEM取得不可'
  return { height: h, source: 'terrain', note: `World Terrain ${h.toFixed(1)}m（${why}）` }
}
