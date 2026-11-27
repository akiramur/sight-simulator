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
    globe: false, // Google 3D Tiles が地表を含むため二重描画を避ける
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
  scene.fog.density = 2.0e-4 // 遠景の見え方に直結。
  scene.fog.minimumBrightness = 0.1
  scene.logarithmicDepthBuffer = true
  // 変化があるときだけ描画する (カメラ移動・タイル読み込み・アニメーション中は自動で描画される)。
  // それ以外 (時刻・影・表示切替・プログラムでの視点設定など) は scene.requestRender() を明示する
  scene.requestRenderMode = true
  scene.maximumRenderTimeChange = Infinity
  // 既定 (true) だとカメラが建物・地形の表面より下に行けず、指定した高さより上に押し上げられる
  // (新宿 30F で期待 172.8m のところ 263.5m に固定されることを確認)。窓位置を高さで指定するため無効にする
  scene.screenSpaceCameraController.enableCollisionDetection = false
  // 引きすぎでタイル数が爆発するのを防ぐ。ズーム対象 (注視点) からの距離の範囲で、カメラの高さそのものの制限ではない
  scene.screenSpaceCameraController.minimumZoomDistance = 1
  scene.screenSpaceCameraController.maximumZoomDistance = 1500

  // 地面標高サンプリング専用の地形 (描画はしない)
  // 失敗してもアプリ全体は止めない (標高 0 で続行)。例: ion トークンの Allowed URLs 不一致 → 403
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
 * Google Photorealistic 3D Tiles を作って scene に追加する (非表示)。
 * 作成時にセッションを張る (3dtiles/root.json) ため、Google を使うときだけ呼ぶ。
 * 失敗 (API キー未設定・429 など) は例外で返す。
 */
export async function createGoogleTileset(viewer: Cesium.Viewer) {
  if (!hasTilesAccess) {
    throw new Error('API キー未設定: .env.local に VITE_GOOGLE_MAPS_API_KEY か VITE_CESIUM_ION_TOKEN を設定してください')
  }
  // enableCollision は既定 true だが、カメラが動くたびに Cesium がカメラ直下の高さを全タイルのモデルへのレイキャストで
  // 求め直し (Scene.getHeight → Tileset.pick)、方位を動かし続けると描画 1 フレームが 0.5〜2 秒になる (東京駅 77F で実測)。
  // カメラの衝突判定は enableCollisionDetection = false で使わないので無効にする
  const tileset = await Cesium.createGooglePhotorealistic3DTileset(undefined, { enableCollision: false })
  // 水平視線は見渡す範囲が広く、SSE 8 だと約1,600タイルで ~2fps。24 で ~30fps (東京駅 30F 実測)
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
