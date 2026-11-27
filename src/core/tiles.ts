import * as Cesium from 'cesium'
import { TILE_CACHE_BYTES, TILE_CACHE_OVERFLOW_BYTES } from './budget'
import { createGoogleTileset } from './viewer'

export type TilesSource = 'google' | 'plateau'

/** Cesium ion の「Japan 3D Buildings」(PLATEAU 由来, Cesium 側でタイル化)。Asset Depot で My Assets に追加が必要。 */
export const PLATEAU_ION_ASSET_ID = 2602291

export interface TilesManager {
  /** 表示するデータを切り替える。失敗時はエラーメッセージ (切替は行われない)。成功時は null */
  set(source: TilesSource): Promise<string | null>
  /** 作成済みの 3D Tiles (影の設定などに使う) */
  all(): Cesium.Cesium3DTileset[]
  /** 表示中のデータ。まだどちらも読み込めていなければ undefined */
  current(): TilesSource | undefined
  /** Google タイルの明るさ調整用シェーダー (Google 未読み込みなら undefined) */
  shader(): Cesium.CustomShader | undefined
  /** PLATEAU の 3D Tiles (未読み込みなら undefined) */
  plateau(): Cesium.Cesium3DTileset | undefined
}

/**
 * Google 3D Tiles (地表を含む。使うときに作成) と PLATEAU (建物のみ → 地形+衛星画像の globe が必要) の切替。
 * - google: globe を非表示、Google タイルを表示
 * - plateau: globe(World Terrain + 衛星画像) と PLATEAU を表示、Google を非表示
 */
export function createTilesManager(
  viewer: Cesium.Viewer,
  terrain: Cesium.TerrainProvider | undefined,
): TilesManager {
  const scene = viewer.scene
  let google: Cesium.Cesium3DTileset | undefined
  let googleShader: Cesium.CustomShader | undefined
  let plateau: Cesium.Cesium3DTileset | undefined
  let globe: Cesium.Globe | undefined
  let source: TilesSource | undefined

  /** Google は使うときに初めて作る (作成時にセッション API を呼ぶため。使わないのに失敗・課金されるのを避ける) */
  async function ensureGoogle() {
    if (google) return
    const created = await createGoogleTileset(viewer)
    google = created.tileset
    googleShader = created.shader
  }

  async function ensurePlateau() {
    if (plateau) return
    const ts = await Cesium.Cesium3DTileset.fromIonAssetId(PLATEAU_ION_ASSET_ID, {
      maximumScreenSpaceError: 16,
      cacheBytes: TILE_CACHE_BYTES,
      maximumCacheOverflowBytes: TILE_CACHE_OVERFLOW_BYTES,
    })
    ts.show = false
    scene.primitives.add(ts)
    plateau = ts
  }

  function ensureGlobe(): Cesium.Globe {
    if (globe) return globe
    const g = new Cesium.Globe(Cesium.Ellipsoid.WGS84)
    g.depthTestAgainstTerrain = true
    g.enableLighting = true // 太陽の向きで昼夜・日向日陰が付く
    if (terrain) g.terrainProvider = terrain
    g.imageryLayers.add(Cesium.ImageryLayer.fromWorldImagery({}))
    scene.globe = g
    globe = g
    return g
  }

  return {
    async set(next) {
      if (next === source) return null
      try {
        if (next === 'plateau') {
          await ensurePlateau()
          ensureGlobe().show = true
          plateau!.show = true
          if (google) google.show = false
        } else {
          await ensureGoogle()
          if (plateau) plateau.show = false
          if (globe) globe.show = false
          google!.show = true
        }
        source = next
        return null
      } catch (e) {
        console.warn('データ切替に失敗', e)
        return next === 'plateau'
          ? 'PLATEAU を読み込めません。Cesium ion の Asset Depot で「Japan 3D Buildings」を My Assets に追加し、トークンのアセット権限を確認してください'
          : String(e)
      }
    },
    all: () => [google, plateau].filter((t): t is Cesium.Cesium3DTileset => !!t),
    current: () => source,
    shader: () => googleShader,
    plateau: () => plateau,
  }
}
