import * as Cesium from 'cesium'
import { offsetLonLat } from '../utils/geo'

export { offsetLonLat }

/**
 * カメラが建物メッシュの内側 (真上に屋根・壁面がある) かを調べ、外に出るまでの前方オフセット(m)を返す。
 * - 既に外側なら 0
 * - maxMeters 以内に外へ出られなければ null (押し出し不能。手動調整が必要)
 *
 * 3D Tiles は壁の中身を持たないため「カメラ位置の表面高さ > カメラ高さ」を内側と判定する。
 * 出た点から更に margin(m) 進めて壁面から離す。
 */
export async function findClearOffset(
  viewer: Cesium.Viewer,
  lon: number,
  lat: number,
  cameraHeight: number,
  headingDeg: number,
  maxMeters = 40,
  step = 1,
  margin = 1,
): Promise<number | null> {
  const scene = viewer.scene
  if (!scene.sampleHeightSupported) return 0

  const count = Math.floor(maxMeters / step) + 1
  const positions: Cesium.Cartographic[] = []
  for (let i = 0; i < count; i++) {
    const p = offsetLonLat(lon, lat, headingDeg, i * step)
    positions.push(Cesium.Cartographic.fromDegrees(p.lon, p.lat))
  }

  const sampled = await scene.sampleHeightMostDetailed(positions)
  for (let i = 0; i < sampled.length; i++) {
    const surface = sampled[i]?.height
    if (surface === undefined || surface < cameraHeight - 0.5) {
      return i === 0 ? 0 : i * step + margin
    }
  }
  return null
}
