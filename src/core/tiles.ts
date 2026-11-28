import * as Cesium from 'cesium'
import { TILE_CACHE_BYTES, TILE_CACHE_OVERFLOW_BYTES } from './budget'
import { createGoogleTileset } from './viewer'
import { withTimeout } from '../utils/withTimeout'

export type TilesSource = 'google' | 'plateau'
export type ImageryStatus = 'idle' | 'loading' | 'failed'

/** Cesium ion's "Japan 3D Buildings" (derived from PLATEAU and tiled by Cesium). Add it to My Assets in Asset Depot. */
export const PLATEAU_ION_ASSET_ID = 2602291

// Cesium 1.147 caches promises for both metadata requests, including failures.
// Drop them after an initialization failure so Retry can make fresh requests.
function resetAerialImageryMetadata() {
  const ion = Cesium.IonImageryProvider as typeof Cesium.IonImageryProvider & {
    _endpointCache?: Record<string, Promise<unknown>>
  }
  const bing = Cesium.BingMapsImageryProvider as typeof Cesium.BingMapsImageryProvider & {
    _metadataCache?: Record<string, Promise<unknown>>
  }
  const defaultAerialKey = `${Cesium.IonWorldImageryStyle.AERIAL}undefinedundefined`
  if (ion._endpointCache) delete ion._endpointCache[defaultAerialKey]
  if (bing._metadataCache) {
    for (const url of Object.keys(bing._metadataCache)) delete bing._metadataCache[url]
  }
}

export interface TilesManager {
  /** Switch the displayed dataset. Returns an error message on failure (without switching), or null on success. */
  set(source: TilesSource): Promise<string | null>
  /** Created 3D Tilesets, used for settings such as shadows. */
  all(): Cesium.Cesium3DTileset[]
  /** Currently displayed dataset, or undefined if neither has loaded yet. */
  current(): TilesSource | undefined
  activeTileset(): Cesium.Cesium3DTileset | undefined
  hasFailed(tileset: Cesium.Cesium3DTileset): boolean
  /** Recreate the active tileset to request failed tiles again, preserving the current camera. */
  reload(signal: AbortSignal): Promise<void>
  retryImagery(): void
  /** Brightness-adjustment shader for Google tiles, or undefined if Google has not loaded. */
  shader(): Cesium.CustomShader | undefined
}

/**
 * Switch between Google 3D Tiles (includes the ground; created on demand) and PLATEAU (buildings only; requires terrain and imagery).
 * - google: hide the globe and show Google tiles
 * - plateau: show the globe (World Terrain + imagery) and PLATEAU; hide Google tiles
 */
export function createTilesManager(
  viewer: Cesium.Viewer,
  terrain: Cesium.TerrainProvider | undefined,
  onImageryStatus: (status: ImageryStatus) => void,
): TilesManager {
  const scene = viewer.scene
  let google: Cesium.Cesium3DTileset | undefined
  let googleShader: Cesium.CustomShader | undefined
  let plateau: Cesium.Cesium3DTileset | undefined
  let globe: Cesium.Globe | undefined
  let source: TilesSource | undefined
  const failedTilesets = new WeakSet<Cesium.Cesium3DTileset>()
  let imagery: Cesium.ImageryLayer | undefined
  let removeImageryListener: (() => void) | undefined
  let imageryStatus: ImageryStatus = 'idle'

  async function loadTileset(next: TilesSource, signal?: AbortSignal) {
    let accepting = true
    const work = next === 'google' ? createGoogleTileset() : Cesium.Cesium3DTileset.fromIonAssetId(PLATEAU_ION_ASSET_ID, {
      maximumScreenSpaceError: 16,
      cacheBytes: TILE_CACHE_BYTES,
      maximumCacheOverflowBytes: TILE_CACHE_OVERFLOW_BYTES,
    }).then((tileset) => ({ tileset, shader: undefined }))
    const pending = work.then((created) => {
      if (!accepting || signal?.aborted || viewer.isDestroyed()) {
        created.tileset.destroy()
        throw new Error('The building tile request was cancelled.')
      }
      return created
    })
    try {
      const { tileset, shader } = await withTimeout(pending, 10000)
      if (signal?.aborted || viewer.isDestroyed()) {
        tileset.destroy()
        return
      }
      const previous = next === 'plateau' ? plateau : google
      tileset.show = next === source
      // A request can fail during the descent, before the eye-level wait starts.
      tileset.tileFailed.addEventListener(() => failedTilesets.add(tileset))
      scene.primitives.add(tileset)
      if (next === 'plateau') plateau = tileset
      else {
        google = tileset
        googleShader = shader
      }
      if (previous) scene.primitives.remove(previous)
    } finally {
      accepting = false
    }
  }

  function publishImageryStatus() {
    onImageryStatus(source === 'plateau' ? imageryStatus : 'idle')
  }

  async function loadImagery(g: Cesium.Globe) {
    if (imageryStatus === 'loading') return
    imageryStatus = 'loading'
    publishImageryStatus()
    removeImageryListener?.()
    if (imagery) g.imageryLayers.remove(imagery)
    imagery = undefined
    try {
      const provider = await withTimeout(Cesium.createWorldImageryAsync(), 8000)
      if (viewer.isDestroyed()) return
      removeImageryListener = provider.errorEvent.addEventListener(() => {
        if (imageryStatus === 'failed') return
        imageryStatus = 'failed'
        if (imagery) imagery.show = false
        scene.requestRender()
        publishImageryStatus()
      })
      imagery = g.imageryLayers.addImageryProvider(provider)
      imageryStatus = 'idle'
      scene.requestRender()
    } catch {
      resetAerialImageryMetadata()
      if (viewer.isDestroyed()) return
      imageryStatus = 'failed'
    }
    publishImageryStatus()
  }

  function ensureGlobe() {
    if (globe) return
    const g = new Cesium.Globe(Cesium.Ellipsoid.WGS84)
    g.depthTestAgainstTerrain = true
    g.enableLighting = true // Apply day/night and lighting based on the sun direction.
    if (terrain) g.terrainProvider = terrain
    scene.globe = g
    globe = g
    void loadImagery(g)
  }

  return {
    async set(next) {
      if (next === source) return null
      try {
        if (next === 'plateau') {
          if (!plateau) await loadTileset(next)
          ensureGlobe()
        } else if (!google) {
          await loadTileset(next)
        }
        if (viewer.isDestroyed()) return 'Sight Mode was closed.'
        source = next
        if (google) google.show = next === 'google'
        if (plateau) plateau.show = next === 'plateau'
        if (globe) globe.show = next === 'plateau'
        publishImageryStatus()
        return null
      } catch (e) {
        console.warn('Could not switch 3D datasets', e)
        return next === 'plateau'
          ? 'Could not load PLATEAU. Add Japan 3D Buildings to My Assets in the Cesium ion Asset Depot and check the token permissions.'
          : String(e)
      }
    },
    all: () => [google, plateau].filter((t): t is Cesium.Cesium3DTileset => !!t),
    current: () => source,
    activeTileset: () => source === 'google' ? google : source === 'plateau' ? plateau : undefined,
    hasFailed: (tileset) => failedTilesets.has(tileset),
    async reload(signal) {
      if (!source || signal.aborted) return
      await loadTileset(source, signal)
    },
    retryImagery() {
      if (source === 'plateau' && globe && imageryStatus === 'failed') void loadImagery(globe)
    },
    shader: () => googleShader,
  }
}
