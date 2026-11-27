import * as Cesium from 'cesium'
import { fetchGsiElevation } from '../services/gsi'
import { resolveGround } from '../utils/elevation'
import { geoidAt, loadGeoidGrid } from '../utils/geoid'

/** World Terrain (ion) による地面の高さ (楕円体高, m)。地形が使えない場合は 0。市街地で国土地理院と最大約6.5mずれる */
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
  /** 楕円体高 (m) */
  height: number
  source: 'gsi' | 'terrain'
  /** 表示用の説明 */
  detail: string
}

const cache = new Map<string, GroundHeight>()

/**
 * 地面の高さ (楕円体高)。国土地理院 DEM の標高 + ジオイド高 (同梱の格子を補間)。
 * 取得できない (海上・国外・格子範囲外・通信失敗) 場合は World Terrain にフォールバックする。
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
  if (result.source === 'gsi') cache.set(key, result) // 成功した値だけキャッシュ (失敗は次回再試行)
  return result
}
