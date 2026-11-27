import * as Cesium from 'cesium'
import { TILE_CACHE_BYTES, TILE_CACHE_OVERFLOW_BYTES } from './budget'
import { createGoogleTileset } from './viewer'

export type TilesSource = 'google' | 'plateau'

/** Cesium ion's "Japan 3D Buildings" (derived from PLATEAU and tiled by Cesium). Add it to My Assets in Asset Depot. */
export const PLATEAU_ION_ASSET_ID = 2602291

export interface TilesManager {
  /** Switch the displayed dataset. Returns an error message on failure (without switching), or null on success. */
  set(source: TilesSource): Promise<string | null>
  /** Created 3D Tilesets, used for settings such as shadows. */
  all(): Cesium.Cesium3DTileset[]
  /** Currently displayed dataset, or undefined if neither has loaded yet. */
  current(): TilesSource | undefined
  /** Brightness-adjustment shader for Google tiles, or undefined if Google has not loaded. */
  shader(): Cesium.CustomShader | undefined
  /** PLATEAU 3D Tiles, or undefined if not loaded. */
  plateau(): Cesium.Cesium3DTileset | undefined
}

/**
 * Switch between Google 3D Tiles (includes the ground; created on demand) and PLATEAU (buildings only; requires terrain and imagery).
 * - google: hide the globe and show Google tiles
 * - plateau: show the globe (World Terrain + imagery) and PLATEAU; hide Google tiles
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

  /** Create Google tiles only when needed; creation starts a session API call, which could fail or incur charges. */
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
    g.enableLighting = true // Apply day/night and lighting based on the sun direction.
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
