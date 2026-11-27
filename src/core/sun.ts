import * as Cesium from 'cesium'
import { configureShadowMap } from './shadows'

/** 日本標準時 (UTC+9) の日付 'YYYY-MM-DD' と 0〜1439 分 → JulianDate */
export function jstToJulian(date: string, minutes: number): Cesium.JulianDate {
  const [y, m, d] = date.split('-').map(Number)
  const utcMs = Date.UTC(y, m - 1, d, 0, minutes - 9 * 60)
  return Cesium.JulianDate.fromDate(new Date(utcMs))
}

/** Cesium の天体計算 (Simon1994) による太陽の方位角(北=0・時計回り, 度)と高度(度)。
 *  描画に使われる太陽方向と同じ計算を使う。 */
export function sunAzEl(
  lon: number,
  lat: number,
  time: Cesium.JulianDate,
): { azimuth: number; elevation: number } {
  const inertial = Cesium.Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(time)
  const rot = Cesium.Transforms.computeTemeToPseudoFixedMatrix(time)
  const fixed = Cesium.Matrix3.multiplyByVector(rot!, inertial, new Cesium.Cartesian3())

  const observer = Cesium.Cartesian3.fromDegrees(lon, lat, 0)
  const enuToFixed = Cesium.Transforms.eastNorthUpToFixedFrame(observer)
  const fixedToEnu = Cesium.Matrix4.inverseTransformation(enuToFixed, new Cesium.Matrix4())
  const toSun = Cesium.Cartesian3.subtract(fixed, observer, new Cesium.Cartesian3())
  const enu = Cesium.Matrix4.multiplyByPointAsVector(fixedToEnu, toSun, new Cesium.Cartesian3())

  const horiz = Math.hypot(enu.x, enu.y)
  const azimuth = (Cesium.Math.toDegrees(Math.atan2(enu.x, enu.y)) + 360) % 360
  const elevation = Cesium.Math.toDegrees(Math.atan2(enu.z, horiz))
  return { azimuth, elevation }
}

/** 地球固定座標系 (ECEF/WC) で、観測点から太陽へ向かう単位ベクトル。
 *  太陽は十分遠いので地球中心からの方向で近似する (誤差 約 0.002°)。 */
export function sunDirectionFixed(time: Cesium.JulianDate): Cesium.Cartesian3 {
  const inertial = Cesium.Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(time)
  const rot = Cesium.Transforms.computeTemeToPseudoFixedMatrix(time)
  const fixed = Cesium.Matrix3.multiplyByVector(rot!, inertial, new Cesium.Cartesian3())
  return Cesium.Cartesian3.normalize(fixed, fixed)
}

/** viewer の時刻・太陽光を日時指定に合わせる */
export function applySun(viewer: Cesium.Viewer, date: string, minutes: number): Cesium.JulianDate {
  const time = jstToJulian(date, minutes)
  viewer.clock.shouldAnimate = false
  viewer.clock.currentTime = time
  // SunLight は影の向き (シャドウマップ) が時刻変更に追従しなかったため、
  // 計算した太陽方向を DirectionalLight で明示する (direction は光が進む向き = 太陽方向の逆)
  viewer.scene.light = new Cesium.DirectionalLight({
    direction: Cesium.Cartesian3.negate(sunDirectionFixed(time), new Cesium.Cartesian3()),
  })
  // 既定 (OFF) だと空の昼夜が太陽位置に連動しない。太陽方向に合わせて大気の明暗を変える
  configureShadowMap(viewer)
  viewer.scene.atmosphere.dynamicLighting = Cesium.DynamicAtmosphereLightingType.SUNLIGHT
  return time
}

/** 季節プリセット (JST 日付, 2026年) */
export const SEASON_PRESETS = [
  { label: '春分', date: '2026-03-20' },
  { label: '夏至', date: '2026-06-21' },
  { label: '秋分', date: '2026-09-23' },
  { label: '冬至', date: '2026-12-22' },
] as const

/**
 * Google 3D Tiles は撮影時の見た目が焼き込まれており、太陽光に反応しない。
 * 昼夜の差を出す簡易補正として、太陽高度から明るさ係数を求めてタイル全体の色に乗じる。
 * (影の向きや日陰は再現しない近似。高度 +10° 以上で 1.0、-6° 以下で 0.15)
 */
export function brightnessFromElevation(elevationDeg: number): number {
  const t = Math.min(1, Math.max(0, (elevationDeg + 6) / 16))
  return 0.15 + 0.85 * t
}

export function createTileBrightnessShader(): Cesium.CustomShader {
  return new Cesium.CustomShader({
    uniforms: { u_brightness: { type: Cesium.UniformType.FLOAT, value: 1.0 } },
    fragmentShaderText: `
      void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
        material.diffuse *= u_brightness;
      }`,
  })
}
