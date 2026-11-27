import * as Cesium from 'cesium'
import { configureShadowMap } from './shadows'

/** Convert a JST (UTC+9) date ('YYYY-MM-DD') and minute of day (0–1439) to JulianDate. */
export function jstToJulian(date: string, minutes: number): Cesium.JulianDate {
  const [y, m, d] = date.split('-').map(Number)
  const utcMs = Date.UTC(y, m - 1, d, 0, minutes - 9 * 60)
  return Cesium.JulianDate.fromDate(new Date(utcMs))
}

/** Sun azimuth (north=0, clockwise; degrees) and elevation (degrees) from Cesium's Simon1994 celestial calculations.
 * Uses the same sun direction as the renderer. */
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

/** Unit vector from the observation point toward the sun in Earth-fixed (ECEF/WC) coordinates.
 * The sun is distant enough to approximate this with the direction from Earth's center (about 0.002° error). */
export function sunDirectionFixed(time: Cesium.JulianDate): Cesium.Cartesian3 {
  const inertial = Cesium.Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(time)
  const rot = Cesium.Transforms.computeTemeToPseudoFixedMatrix(time)
  const fixed = Cesium.Matrix3.multiplyByVector(rot!, inertial, new Cesium.Cartesian3())
  return Cesium.Cartesian3.normalize(fixed, fixed)
}

/** Set the viewer time and sunlight to the requested date and time. */
export function applySun(viewer: Cesium.Viewer, date: string, minutes: number): Cesium.JulianDate {
  const time = jstToJulian(date, minutes)
  viewer.clock.shouldAnimate = false
  viewer.clock.currentTime = time
  // SunLight did not update shadow-map direction when time changed, so set the calculated sun direction with DirectionalLight.
  // direction is the direction light travels, opposite to the direction toward the sun.
  viewer.scene.light = new Cesium.DirectionalLight({
    direction: Cesium.Cartesian3.negate(sunDirectionFixed(time), new Cesium.Cartesian3()),
  })
  // By default (OFF), sky day/night does not follow the sun position. Adjust atmospheric brightness to match the sun direction.
  configureShadowMap(viewer)
  viewer.scene.atmosphere.dynamicLighting = Cesium.DynamicAtmosphereLightingType.SUNLIGHT
  return time
}

/** Seasonal presets (JST dates, 2026). */
export const SEASON_PRESETS = [
  { label: 'Spring equinox', date: '2026-03-20' },
  { label: 'Summer solstice', date: '2026-06-21' },
  { label: 'Autumn equinox', date: '2026-09-23' },
  { label: 'Winter solstice', date: '2026-12-22' },
] as const

/**
 * Google 3D Tiles bake in the appearance from capture time and do not respond to sunlight.
 * As a simple day/night adjustment, derive a brightness factor from solar elevation and apply it to the entire tileset.
 * This approximation does not reproduce shadow direction or shaded areas (1.0 above +10°, 0.15 below -6°).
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
