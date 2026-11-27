import * as Cesium from 'cesium'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import { trackTileset } from './perf'
import { createTileBrightnessShader } from './sun'
import { TILE_CACHE_BYTES, TILE_CACHE_OVERFLOW_BYTES } from './budget'

const ionToken = import.meta.env.VITE_CESIUM_ION_TOKEN as string | undefined
const googleKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined

if (ionToken) Cesium.Ion.defaultAccessToken = ionToken
if (googleKey) Cesium.GoogleMaps.defaultApiKey = googleKey

export const hasTilesAccess = Boolean(googleKey || ionToken)
export const hasTerrainAccess = Boolean(ionToken)

export async function createViewer(container: HTMLElement) {
  const viewer = new Cesium.Viewer(container, {
    globe: false, // Google 3D Tiles include the ground, so avoid drawing it twice.
    baseLayerPicker: false,
    geocoder: false,
    homeButton: false,
    sceneModePicker: false,
    navigationHelpButton: false,
    animation: false,
    timeline: false,
    fullscreenButton: false,
    infoBox: false,
    selectionIndicator: false,
  })

  const scene = viewer.scene
  if (scene.skyAtmosphere) scene.skyAtmosphere.show = true
  scene.fog.enabled = true
  scene.fog.density = 2.0e-4 // Strongly affects the appearance of distant views.
  scene.fog.minimumBrightness = 0.1
  scene.logarithmicDepthBuffer = true
  // Render only when something changes (camera movement, tile loading, and animation trigger renders automatically).
  // For other changes (time, shadows, visibility, or programmatic viewpoint changes), call scene.requestRender() explicitly.
  scene.requestRenderMode = true
  scene.maximumRenderTimeChange = Infinity
  // The default (true) prevents the camera from going below building or terrain surfaces and can lift it above the requested height.
  // At Shinjuku 30F, it fixed the camera at 263.5m instead of the expected 172.8m. Disable it to set window height precisely.
  scene.screenSpaceCameraController.enableCollisionDetection = false
  // Prevent excessive zoom-out from loading too many tiles. This limits distance from the zoom target, not camera height.
  scene.screenSpaceCameraController.minimumZoomDistance = 1
  scene.screenSpaceCameraController.maximumZoomDistance = 1500

  // Terrain used only to sample ground elevation (not rendered).
  // Do not stop the app on failure; continue at elevation 0. For example, mismatched ion token Allowed URLs can return 403.
  let terrain: Cesium.TerrainProvider | undefined
  if (hasTerrainAccess) {
    try {
      terrain = await Cesium.createWorldTerrainAsync()
    } catch (e) {
      console.warn('World Terrain を取得できません。標高 0m で続行します (ion トークンの Allowed URLs を確認)', e)
    }
  }

  return { viewer, terrain }
}

/**
 * Create Google Photorealistic 3D Tiles and add them to the scene (hidden).
 * Creating the tileset starts a session (3dtiles/root.json), so call this only when Google data is needed.
 * Failures (missing API key, 429, etc.) are thrown as exceptions.
 */
export async function createGoogleTileset(viewer: Cesium.Viewer) {
  if (!hasTilesAccess) {
    throw new Error('API キー未設定: .env.local に VITE_GOOGLE_MAPS_API_KEY か VITE_CESIUM_ION_TOKEN を設定してください')
  }
  // enableCollision defaults to true, but Cesium raycasts all tile models to recalculate ground height beneath the camera on each move
  // (Scene.getHeight → Tileset.pick). At Tokyo Station 77F, rotating continuously made each frame take 0.5–2 seconds.
  // Collision detection is disabled via enableCollisionDetection = false, so disable this too.
  const tileset = await Cesium.createGooglePhotorealistic3DTileset(undefined, { enableCollision: false })
  // A level view covers a wide area. SSE 8 loaded about 1,600 tiles at ~2fps; SSE 24 reached ~30fps (Tokyo Station 30F measurements).
  tileset.maximumScreenSpaceError = 24
  tileset.cacheBytes = TILE_CACHE_BYTES
  tileset.maximumCacheOverflowBytes = TILE_CACHE_OVERFLOW_BYTES
  const shader = createTileBrightnessShader()
  tileset.customShader = shader
  tileset.show = false
  trackTileset(tileset)
  viewer.scene.primitives.add(tileset)
  return { tileset, shader }
}
