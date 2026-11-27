import * as Cesium from 'cesium'

/** Property that uniquely identifies a PLATEAU building (CityGML gml:id). */
const ID_PROP = 'gml:id'

/** Height above the camera from which to cast the inside/outside detection ray; exceeds the 634m Tokyo Skytree. */
const RAY_START_ABOVE_CAMERA = 1000

/** Scene#pickFromRay is implemented but missing from the type definitions (marked @private). */
interface RayPicker {
  pickFromRay(
    ray: Cesium.Ray,
    objectsToExclude?: object[],
  ): { object: unknown; position?: Cesium.Cartesian3 } | undefined
}

/** Wait for loading to finish, giving up after timeoutMs. Returns immediately if already loaded. */
function waitAllLoaded(tileset: Cesium.Cesium3DTileset, timeoutMs: number): Promise<void> {
  if (tileset.tilesLoaded) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(done, timeoutMs)
    const remove = tileset.allTilesLoaded.addEventListener(done)
    function done() {
      clearTimeout(timer)
      remove()
      resolve()
    }
  })
}

/** Wait for n frames to render so style changes take effect in rendering and picking. */
function waitFrames(viewer: Cesium.Viewer, n: number): Promise<void> {
  return new Promise((resolve) => {
    let left = n
    // In requestRenderMode, postRender does not fire until a frame is rendered, so request one explicitly and add a timeout.
    const timer = setTimeout(finish, 2000)
    const remove = viewer.scene.postRender.addEventListener(() => {
      if (--left <= 0) finish()
      else viewer.scene.requestRender()
    })
    function finish() {
      clearTimeout(timer)
      remove()
      resolve()
    }
    viewer.scene.requestRender()
  })
}

/** Most recent result. Skip repeat checks at the same position and height, because hidden buildings no longer hit and would reappear. */
let last: { tileset: Cesium.Cesium3DTileset; key: string; count: Promise<number> } | undefined

/**
 * Hide a building when the camera is inside it (a roof is directly overhead).
 * Each 3D Tiles building is a separate feature, so a style show condition can hide only that building.
 * Returns the number of buildings hidden.
 *
 * Cast a ray straight down and treat any hit roof above the camera as a building containing the camera.
 * (Back faces of walls are not rendered or picked, so they cannot be detected from the camera position.)
 */
export function hideOwnBuilding(
  viewer: Cesium.Viewer,
  tileset: Cesium.Cesium3DTileset,
  lon: number,
  lat: number,
  cameraHeight: number,
): Promise<number> {
  const key = `${lon},${lat},${cameraHeight.toFixed(2)}`
  if (last && last.tileset === tileset && last.key === key) return last.count // Reuse an in-progress check too.
  const count = compute(viewer, tileset, lon, lat, cameraHeight)
  last = { tileset, key, count }
  count.catch(() => {
    if (last?.count === count) last = undefined
  })
  return count
}

async function compute(
  viewer: Cesium.Viewer,
  tileset: Cesium.Cesium3DTileset,
  lon: number,
  lat: number,
  cameraHeight: number,
): Promise<number> {

  await waitAllLoaded(tileset, 8000)
  // Restore previously hidden buildings so roofs can be detected while visible.
  tileset.style = undefined
  await waitFrames(viewer, 3)

  // The ray must start above the roof; from inside, it would miss the back faces of walls and roofs.
  // Start well above Japan's tallest structure, Tokyo Skytree (634m).
  const origin = Cesium.Cartesian3.fromDegrees(lon, lat, cameraHeight + RAY_START_ABOVE_CAMERA)
  const target = Cesium.Cartesian3.fromDegrees(lon, lat, cameraHeight)
  const direction = Cesium.Cartesian3.normalize(
    Cesium.Cartesian3.subtract(target, origin, new Cesium.Cartesian3()),
    new Cesium.Cartesian3(),
  )
  const ray = new Cesium.Ray(origin, direction)

  // Exclude each hit and repeat, checking up to eight roofs from highest to lowest.
  const ids = new Set<string>()
  const excluded: object[] = []
  for (let i = 0; i < 8; i++) {
    const hit = (viewer.scene as unknown as RayPicker).pickFromRay(ray, excluded)
    if (!hit) break
    excluded.push(hit.object as object)
    const feature = hit.object
    if (!(feature instanceof Cesium.Cesium3DTileFeature) || feature.tileset !== tileset) continue
    if (!hit.position) continue
    const roof = Cesium.Cartographic.fromCartesian(hit.position).height
    const id = feature.getProperty(ID_PROP) as string | undefined
    if (id && roof > cameraHeight) ids.add(id)
  }

  tileset.style =
    ids.size === 0
      ? undefined
      : new Cesium.Cesium3DTileStyle({
          show: [...ids].map((id) => `\${feature['${ID_PROP}']} !== '${id}'`).join(' && '),
        })
  return ids.size
}

/** Restore hidden buildings. */
export function showAllBuildings(tileset: Cesium.Cesium3DTileset): void {
  last = undefined
  tileset.style = undefined
}
