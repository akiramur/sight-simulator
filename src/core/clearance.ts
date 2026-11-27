import * as Cesium from 'cesium'
import { offsetLonLat } from '../utils/geo'
import { withTimeout } from '../utils/withTimeout'

/**
 * Sample the displayed dataset and return the forward offset needed to exit.
 * - Returns 0 if already outside.
 * - Returns null if it cannot exit within 40m (manual adjustment is required).
 *
 * 3D Tiles have no wall interiors, so consider the camera inside when surface height at its position exceeds camera height.
 * Choose a measured position beyond the wall instead of adding an unchecked offset.
 */
export async function findClearOffset(
  scene: Cesium.Scene,
  tileset: Cesium.Cesium3DTileset | undefined,
  lon: number,
  lat: number,
  cameraHeight: number,
  headingDeg: number,
): Promise<number | null> {
  if (!scene.sampleHeightSupported) throw new Error('This device cannot inspect building heights.')
  if (!tileset?.show) throw new Error('No 3D tiles are currently displayed.')

  const outside = (point?: Cesium.Cartographic) => point?.height === undefined || point.height < cameraHeight - 0.5
  let rejectSample: (error: Error) => void
  const failed = new Promise<never>((_, reject) => { rejectSample = reject })
  const removeListener = tileset.tileFailed.addEventListener(() => rejectSample(new Error('Could not load the tiles needed to check building clearance.')))
  const sample = (positions: Cesium.Cartographic[]) => {
    if (!tileset.show) throw new Error('The displayed dataset changed.')
    scene.requestRender()
    return withTimeout(Promise.race([scene.sampleHeightMostDetailed(positions), failed]), 8000)
  }
  try {
    const [origin] = await sample([Cesium.Cartographic.fromDegrees(lon, lat)])
    if (outside(origin)) return 0

    const step = 2
    const positions = Array.from({ length: 20 }, (_, i) => {
      const p = offsetLonLat(lon, lat, headingDeg, (i + 1) * step)
      return Cesium.Cartographic.fromDegrees(p.lon, p.lat)
    })
    const sampled = await sample(positions)
    for (let i = 1; i < sampled.length; i++) {
      if (outside(sampled[i - 1]) && outside(sampled[i])) return (i + 1) * step
    }
    return null
  } finally {
    removeListener()
  }
}
