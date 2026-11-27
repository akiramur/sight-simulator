import * as Cesium from 'cesium'
import { fetchGsiElevation } from '../services/gsi'
import { resolveGround } from '../utils/elevation'
import { geoidAt, loadGeoidGrid } from '../utils/geoid'

/** Ground ellipsoid height (m) from World Terrain (ion), or 0 if unavailable. It can differ from GSI by up to about 6.5m in urban areas. */
export async function getTerrainHeight(
  terrain: Cesium.TerrainProvider | undefined,
  lon: number,
  lat: number,
): Promise<number> {
  if (!terrain) return 0
  const [pos] = await Cesium.sampleTerrainMostDetailed(terrain, [
    Cesium.Cartographic.fromDegrees(lon, lat),
  ])
  return pos.height ?? 0
}

export interface GroundHeight {
  /** Ellipsoid height (m). */
  height: number
  source: 'gsi' | 'terrain'
  /** Human-readable description. */
  detail: string
}

const cache = new Map<string, GroundHeight>()

/**
 * Ground ellipsoid height: GSI DEM elevation plus geoid height (interpolated from the bundled grid).
 * Falls back to World Terrain when unavailable (ocean, outside Japan/grid coverage, or network failure).
 */
export async function resolveGroundHeight(
  terrain: Cesium.TerrainProvider | undefined,
  lon: number,
  lat: number,
): Promise<GroundHeight> {
  const key = `${lon.toFixed(6)},${lat.toFixed(6)}`
  const hit = cache.get(key)
  if (hit) return hit

  await loadGeoidGrid()
  const r = await resolveGround(lon, lat, {
    fetchGsi: fetchGsiElevation,
    geoidAt,
    terrainHeight: (lo, la) => getTerrainHeight(terrain, lo, la),
  })
  const result: GroundHeight = {
    height: r.height,
    source: r.source === 'gsi+geoid' ? 'gsi' : 'terrain',
    detail: r.note,
  }
  if (result.source === 'gsi') cache.set(key, result) // Cache successful values only; retry failures next time.
  return result
}
