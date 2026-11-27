// 階数 → 楕円体高 (Cesium の絶対 Z)。Cesium 非依存の純関数 + 地面高の解決。
import { EYE_OFFSET, FLOOR_HEIGHT, FLOOR_RANGE } from '../config'

export interface FloorOptions {
  floorHeight?: number // 階高 (m)
  eyeOffset?: number // 床からの目線高 (m)
}

export function clampFloor(floor: number): number {
  return Math.min(FLOOR_RANGE.max, Math.max(FLOOR_RANGE.min, Math.round(floor)))
}

/**
 * 楕円体高 (m) = 地面の楕円体高 + (階 - 1) × 階高 + 目線。
 * N 階の床は地面から (N-1) 階分上 (1F の目線 = 地面 + 目線高)。
 */
export function floorToEllipsoidHeight(floor: number, groundEllipsoidHeight: number, opts: FloorOptions = {}): number {
  const { floorHeight = FLOOR_HEIGHT, eyeOffset = EYE_OFFSET } = opts
  return groundEllipsoidHeight + (clampFloor(floor) - 1) * floorHeight + eyeOffset
}

/** 逆変換: 現在の高さが何階相当か (範囲内に丸める) */
export function heightToFloor(height: number, groundEllipsoidHeight: number, opts: FloorOptions = {}): number {
  const { floorHeight = FLOOR_HEIGHT, eyeOffset = EYE_OFFSET } = opts
  return clampFloor((height - groundEllipsoidHeight - eyeOffset) / floorHeight + 1)
}

/**
 * カメラの楕円体高を、描画している地形 (surface) の上に収める。
 * 描画地形 (World Terrain) は国土地理院 DEM と数 m〜10m 超ずれることがあり、低い階だと地形の下に潜って
 * 地面の裏側が見えるため、地形 + 目線高 を下限にする。階数が高く地形より上にあるときは変えない。
 * surface が不明 (地形なし・未取得) ならそのまま返す。
 */
export function liftAboveSurface(height: number, surface: number | undefined, eyeOffset = EYE_OFFSET): number {
  return surface === undefined ? height : Math.max(height, surface + eyeOffset)
}

export interface GroundResolution {
  /** 楕円体高 (m) */
  height: number
  source: 'gsi+geoid' | 'terrain'
  note: string
}

export interface GroundDeps {
  fetchGsi: (lon: number, lat: number) => Promise<{ elevation: number; hsrc: string } | null>
  /** ジオイド高 (m)。対象範囲外は null */
  geoidAt: (lon: number, lat: number) => number | null
  /** World Terrain の楕円体高。無ければ 0 扱い */
  terrainHeight?: (lon: number, lat: number) => Promise<number>
}

/**
 * 地面の楕円体高 = 国土地理院 DEM 標高 + ジオイド高。
 * DEM が取れない/ジオイド対象範囲外のときは World Terrain にフォールバックする (市街地で最大約 6.5m ずれる)。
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
