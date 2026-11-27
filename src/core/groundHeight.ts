import * as Cesium from 'cesium'
import { fetchGsiElevation } from '../services/gsi'
import { resolveGround } from '../utils/elevation'
import { geoidAt, loadGeoidGrid } from '../utils/geoid'
import { withTimeout } from '../utils/withTimeout'

/** Ground ellipsoid height (m) from World Terrain (ion), or undefined if unavailable. */
export async function getTerrainHeight(
  terrain: Cesium.TerrainProvider | undefined,
  lon: number,
  lat: number,
): Promise<number | undefined> {
  if (!terrain) return undefined
  const [pos] = await withTimeout(Cesium.sampleTerrainMostDetailed(terrain, [
    Cesium.Cartographic.fromDegrees(lon, lat),
  ], true), 8000)
  return pos?.height
}

export interface GroundHeight {
  /** Ellipsoid height (m). */
  height: number | null
  source: 'gsi' | 'terrain' | 'unavailable'
  /** Human-readable description. */
  detail: string
}

const cache = new Map<string, GroundHeight>()

/**
 * Ground ellipsoid height: GSI DEM elevation plus geoid height (interpolated from the bundled grid).
 * Falls back to World Terrain when unavailable (ocean, outside Japan/grid coverage, or network failure).
 */
export async function resolveGroundHeight(
  surface: Promise<number | undefined>,
  lon: number,
  lat: number,
): Promise<GroundHeight> {
  const key = `${lon.toFixed(6)},${lat.toFixed(6)}`
  const hit = cache.get(key)
  if (hit) return hit

  try {
    await loadGeoidGrid()
  } catch (e) {
    console.warn('Could not load the geoid grid. Falling back to World Terrain.', e)
  }
  const r = await resolveGround(lon, lat, {
    fetchGsi: fetchGsiElevation,
    geoidAt,
    terrainHeight: () => surface,
  })
  const result: GroundHeight = {
    height: r.height,
    source: r.source === 'gsi+geoid' ? 'gsi' : r.source,
    detail: r.note,
  }
  if (result.source === 'gsi') cache.set(key, result) // Cache successful values only; retry failures next time.
  return result
}
