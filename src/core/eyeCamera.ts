import * as Cesium from 'cesium'
import { floorToEllipsoidHeight, liftAboveSurface } from '../utils/elevation'
import { offsetLonLat } from './clearance'

export interface EyeState {
  lon: number
  lat: number
  groundHeight: number
  floor: number
  heading: number // 度
  fov: number // 度
  forwardOffset?: number // 視線方向へ進める距離 (m)。壁面から外に出すため
  /** 描画している地形の楕円体高。指定すると、カメラがその上 (+目線高) より下にならないよう持ち上げる */
  surfaceHeight?: number
}

/** 階数 → 楕円体高。実体は utils/elevation.ts (Cesium 非依存) */
export const floorToHeight = floorToEllipsoidHeight

/** 水平 (pitch 0) のアイレベルカメラを配置する */
export function setEye(viewer: Cesium.Viewer, s: EyeState): void {
  const camera = viewer.camera
  const p = offsetLonLat(s.lon, s.lat, s.heading, s.forwardOffset ?? 0)
  camera.setView({
    destination: Cesium.Cartesian3.fromDegrees(
      p.lon,
      p.lat,
      liftAboveSurface(floorToHeight(s.floor, s.groundHeight), s.surfaceHeight),
    ),
    orientation: {
      heading: Cesium.Math.toRadians(s.heading),
      pitch: 0,
      roll: 0,
    },
  })
  const frustum = camera.frustum
  if (frustum instanceof Cesium.PerspectiveFrustum) {
    frustum.fov = Cesium.Math.toRadians(s.fov)
  }
}
