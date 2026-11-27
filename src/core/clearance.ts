import * as Cesium from 'cesium'
import { offsetLonLat } from '../utils/geo'

export { offsetLonLat }

/**
 * Check whether the camera is inside a building mesh (roof or wall overhead) and return the forward offset (m) needed to exit.
 * - Returns 0 if already outside.
 * - Returns null if it cannot exit within maxMeters (manual adjustment is required).
 *
 * 3D Tiles have no wall interiors, so consider the camera inside when surface height at its position exceeds camera height.
 * Move an additional margin (m) beyond the exit point to clear the wall.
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
