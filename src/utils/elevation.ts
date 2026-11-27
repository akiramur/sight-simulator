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
  height: number | null
  source: 'gsi+geoid' | 'terrain' | 'unavailable'
  note: string
}

export interface GroundDeps {
  fetchGsi: (lon: number, lat: number) => Promise<{ elevation: number; hsrc: string } | null>
  /** Geoid height (m), or null outside the covered area. */
  geoidAt: (lon: number, lat: number) => number | null
  /** World Terrain ellipsoid height, or undefined if unavailable. */
  terrainHeight?: (lon: number, lat: number) => Promise<number | undefined>
}

function formatDemSource(source: string | undefined): string {
  const resolution = source?.match(/^\s*(\d+(?:\.\d+)?)\s*m/i)?.[1]
  const method = source?.includes('レーザ') ? 'LiDAR' : source?.includes('写真測量') ? 'photogrammetry' : undefined
  return [resolution ? `${resolution} m grid` : undefined, method].filter(Boolean).join(', ')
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
        const source = formatDemSource(gsi.hsrc)
        return {
          height: gsi.elevation + geoid,
          source: 'gsi+geoid',
          note: `GSI DEM: ${gsi.elevation.toFixed(1)} m + geoid: ${geoid.toFixed(2)} m${source ? ` (${source})` : ''}`,
        }
      }
    } catch (e) {
      console.warn('Could not load the GSI DEM. Falling back to World Terrain.', e)
    }
  }
  const why = geoid === null ? 'outside the geoid grid' : 'GSI DEM unavailable'
  try {
    const h = await deps.terrainHeight?.(lon, lat)
    if (h !== undefined && Number.isFinite(h)) {
      return { height: h, source: 'terrain', note: `World Terrain: ${h.toFixed(1)} m (${why})` }
    }
  } catch (e) {
    console.warn('Could not load elevation from World Terrain.', e)
  }
  return { height: null, source: 'unavailable', note: 'Elevation unavailable. Using 0 m as a temporary ground height.' }
}
