import * as Cesium from 'cesium'
import { floorToEllipsoidHeight, liftAboveSurface } from '../utils/elevation'

export interface EyeState {
  lon: number
  lat: number
  groundHeight: number
  floor: number
  heading: number // Degrees.
  fov: number // Degrees.
  /** Ellipsoid height of the rendered terrain. If set, lift the camera to at least this height plus eye offset. */
  surfaceHeight?: number
}

/** Convert floor to ellipsoid height; implementation is in Cesium-independent utils/elevation.ts. */
export const floorToHeight = floorToEllipsoidHeight

export function setCameraFov(camera: Cesium.Camera, degrees: number): void {
  const frustum = camera.frustum
  if (frustum instanceof Cesium.PerspectiveFrustum) {
    frustum.fov = Cesium.Math.toRadians(degrees)
  }
}

/** Place a level (pitch 0) eye-level camera. */
export function setEye(viewer: Cesium.Viewer, s: EyeState): void {
  const camera = viewer.camera
  camera.setView({
    destination: Cesium.Cartesian3.fromDegrees(
      s.lon,
      s.lat,
      liftAboveSurface(floorToHeight(s.floor, s.groundHeight), s.surfaceHeight),
    ),
    orientation: {
      heading: Cesium.Math.toRadians(s.heading),
      pitch: 0,
      roll: 0,
    },
  })
  setCameraFov(camera, s.fov)
}
