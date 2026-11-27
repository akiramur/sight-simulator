import * as Cesium from 'cesium'
import { floorToEllipsoidHeight, liftAboveSurface } from '../utils/elevation'
import { offsetLonLat } from './clearance'

export interface EyeState {
  lon: number
  lat: number
  groundHeight: number
  floor: number
  heading: number // Degrees.
  fov: number // Degrees.
  forwardOffset?: number // Distance to move along the view direction (m), to clear a wall.
  /** Ellipsoid height of the rendered terrain. If set, lift the camera to at least this height plus eye offset. */
  surfaceHeight?: number
}

/** Convert floor to ellipsoid height; implementation is in Cesium-independent utils/elevation.ts. */
export const floorToHeight = floorToEllipsoidHeight

/** Place a level (pitch 0) eye-level camera. */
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
