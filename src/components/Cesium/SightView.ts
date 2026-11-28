import '../../styles/main.css'
import * as Cesium from 'cesium'
import { findPreset, FLOOR_RANGE, FOV_RANGE, SITES } from '../../config'
import { createViewer } from '../../core/viewer'
import { getTerrainHeight, loadGroundSnapshot, type GroundHeight } from '../../core/groundHeight'
import { floorToHeight, setCameraFov, setEye } from '../../core/eyeCamera'
import { findClearOffset } from '../../core/clearance'
import { applySun, brightnessFromElevation, sunAzEl } from '../../core/sun'
import { setShadows } from '../../core/shadows'
import { createTilesManager } from '../../core/tiles'
import { createSightStore, type SightStore } from '../../state/store'
import { heightToFloor, liftAboveSurface } from '../../utils/elevation'
import { normalizeHeading, offsetLonLat } from '../../utils/geo'
import { createPanel, type PanelHandle, type PanelState } from '../../ui/panel'
import { createUsageBox } from '../../ui/usage'
import { measureFps } from '../../core/perf'
import { startUsageTracking } from '../../core/usage'

function todayJst(): string {
  const d = new Date(Date.now() + 9 * 3600 * 1000)
  return d.toISOString().slice(0, 10)
}

/** Sight Mode viewpoint (used to exchange state with Mapbox). */
export interface SightEntry {
  lat: number
  lng: number
  heading: number
  floor?: number
}

export type TileReadiness = 'ready' | 'timeout' | 'failed' | 'cancelled'

export interface SightHandle {
  /** Move the viewpoint to a location and heading; treat it as a preset if coordinates match one. */
  goTo(v: SightEntry, opts?: { aerial?: boolean }): Promise<void>
  /** Descend from the aerial position (after goTo with aerial) to eye level; resolves when complete. */
  descend(durationSec?: number): Promise<void>
  /** Wait for visible tiles, optionally accepting a partial view or detecting a stalled retry. */
  whenTilesLoaded(timeoutMs: number, options?: {
    signal?: AbortSignal
    allowPartial?: boolean
    stallMs?: number
  }): Promise<TileReadiness>
  onTilesLoaded(signal: AbortSignal, onReady: () => void): void
  reloadTiles(signal: AbortSignal): Promise<void>
  /** Current viewpoint, used when returning to Mapbox. */
  getView(): { lat: number; lng: number; heading: number; floor: number }
  /** Stop rendering while exploring; keep the Viewer for reuse. */
  pause(): void
  resume(): void
  destroy(): void
}

const CUSTOM_ID = 'custom'
const AERIAL_HEIGHT = 200 // Height above eye level for the aerial position (m), looking down at the target at pitch -45°.
const EPS = 1e-6
/** Treat camera movement of at least this distance (m) as user input in Cesium. */
const MOVED_EPS_M = 0.5
/** Wait this many milliseconds after interaction stops, then sync and run one inside/outside check. */
const MOVED_DEBOUNCE_MS = 400

export async function mountSightView(
  app: HTMLElement,
  entry?: SightEntry,
  sight?: SightStore, // Shared store; standalone sight.html creates its own store.
): Promise<SightHandle> {
  const { store, actions } = sight ?? createSightStore()
  startUsageTracking()
  const cesiumEl = document.createElement('div')
  cesiumEl.className = 'h-full w-full'
  const panelEl = document.createElement('div')
  app.append(cesiumEl, panelEl)

  const { viewer, terrain } = await createViewer(cesiumEl)

  const presetAt = (lng: number, lat: number, floor?: number) => findPreset(lng, lat, floor, EPS)
  const start = entry ? presetAt(entry.lng, entry.lat, entry.floor) : undefined
  // Current viewpoint: preset coordinates when a preset is selected, or an arbitrary map location otherwise.
  let pos = entry ? { lon: entry.lng, lat: entry.lat } : { lon: SITES[0].lon, lat: SITES[0].lat }
  const here = () => ({ id: state.siteId, lon: pos.lon, lat: pos.lat })
  /** Publish the current viewpoint to the store (origin: cesium; subscribers ignore their own updates). */
  const publish = () => {
    actions.setPosition(pos.lat, pos.lon, 'cesium')
    actions.setFloor(state.floor, 'cesium')
    actions.setHeading(state.heading, 'cesium')
  }

  const state: PanelState = {
    siteId: entry ? (start?.id ?? CUSTOM_ID) : SITES[0].id,
    floor: entry?.floor ?? start?.floor ?? FLOOR_RANGE.default,
    heading: entry ? entry.heading : SITES[0].heading,
    fov: FOV_RANGE.default,
    autoClear: true,
    date: todayJst(),
    minutes: 12 * 60,
    shadow: false,
    tiles: store.getState().tiles, // Defaults to VITE_SIGHT_DEFAULT_TILES; loaded below during startup.
  }
  let groundHeight = 0
  // Keep pos anchored at the tower for the ground height, map pin, and share URL.
  const deckPreset = () => SITES.find((s) => s.id === state.siteId && s.floor === state.floor && s.windowOffset !== undefined)
  const deckWindow = () => {
    const site = deckPreset()
    if (site?.windowOffset === undefined) return undefined
    return offsetLonLat(pos.lon, pos.lat, site.heading, site.windowOffset)
  }
  // Height of rendered terrain (World Terrain). PLATEAU renders a globe, so use this lower bound to keep low-floor cameras above terrain.
  let surfaceHeight: number | undefined
  // Use the terrain lower bound for both datasets, independent of what is displayed.
  const surfaceFloor = () => deckPreset() ? undefined : surfaceHeight
  /** Convert floor to camera ellipsoid height, keeping it above rendered terrain in PLATEAU mode. */
  const eyeHeightOf = (floor: number) => liftAboveSurface(floorToHeight(floor, groundHeight), surfaceFloor())
  let panel: PanelHandle | undefined
  const tiles = createTilesManager(viewer, terrain, (status) => panel?.setImageryStatus(status))
  let ground: GroundHeight | undefined
  let groundRequest = 0
  let groundPending = true
  let eyeAnchor: typeof pos | undefined
  const refreshGroundLabel = () => {
    if (!ground || groundPending) {
      panel?.setGround('Loading elevation…')
      return
    }
    const height = viewer.camera.positionCartographic.height
    const eyePlaced = eyeAnchor === pos
    const lift = eyePlaced && ground.height !== null
      ? height - floorToHeight(state.floor, ground.height)
      : 0
    const note = lift > 0.05 ? ` (raised ${lift.toFixed(1)} m above the original eye level to clear the terrain)` : ''
    const eye = eyePlaced || store.getState().mode === 'sight' ? ` → Eye level: ${height.toFixed(1)} m above the ellipsoid${note}` : ''
    panel?.setGround(ground.detail + eye, ground.source !== 'gsi')
  }
  const updateSun = () => {
    const site = here()
    const time = applySun(viewer, state.date, state.minutes)
    const { azimuth, elevation } = sunAzEl(site.lon, site.lat, time)
    panel?.setSun(azimuth, elevation)
    tiles.shader()?.setUniform('u_brightness', brightnessFromElevation(elevation))
    viewer.scene.requestRender()
  }
  let clearance: { key: string; result: Promise<number | null> } | undefined
  let token = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let adjustingEye = false
  let aerialPending = false // While true, place the camera at the aerial position after resolving ground height.
  // Track the last applied camera pose so delayed moveEnd events cannot overwrite pending panel input.
  let placedAt = Cesium.Cartesian3.clone(viewer.camera.positionWC)
  let lastCameraHeading = viewer.camera.heading
  const markPlaced = () => {
    placedAt = Cesium.Cartesian3.clone(viewer.camera.positionWC, placedAt)
    lastCameraHeading = viewer.camera.heading
  }
  const place = (s: Parameters<typeof setEye>[1]) => {
    setEye(viewer, s)
    eyeAnchor = pos
    markPlaced()
    refreshGroundLabel()
    viewer.scene.requestRender() // Render changes such as FOV in requestRenderMode.
  }
  const previewEye = () => {
    if (groundPending || aerialPending) return
    // Reuse the currently displayed horizontal position until the slider is committed.
    const cameraPosition = viewer.camera.positionCartographic
    const target = eyeAnchor === pos ? {
      lon: Cesium.Math.toDegrees(cameraPosition.longitude),
      lat: Cesium.Math.toDegrees(cameraPosition.latitude),
    } : pos
    place({ ...state, ...target, groundHeight, surfaceHeight: surfaceFloor() })
  }
  const resolveEyePosition = async (height: number, request: number) => {
    const at = pos
    const windowPosition = deckWindow()
    if (windowPosition) {
      panel?.setNote('View from just outside the observation deck window.')
      return windowPosition
    }
    if (!state.autoClear) {
      panel?.setOffset(0)
      return at
    }
    const heading = state.heading
    const key = `${state.tiles},${at.lon},${at.lat},${height},${heading}`
    if (clearance?.key !== key) {
      const result = findClearOffset(viewer.scene, tiles.activeTileset(), at.lon, at.lat, height, heading)
      clearance = { key, result }
    }
    const check = clearance
    panel?.setOffset(0, true)
    try {
      const offset = await check.result
      if (request !== token) return undefined
      panel?.setOffset(offset)
      return offset ? offsetLonLat(at.lon, at.lat, heading, offset) : at
    } catch {
      if (clearance === check) clearance = undefined
      if (request !== token) return undefined
      panel?.setNote('Could not find a clear outside view. Move the viewpoint on the map or try again.')
      return at
    }
  }
  const apply = () => {
    if (groundPending || adjustingEye) return
    clearTimeout(timer)
    const request = ++token
    const positionCamera = async () => {
      const target = await resolveEyePosition(eyeHeightOf(state.floor), request)
      if (!target || request !== token) return
      place({ ...state, ...target, groundHeight, surfaceHeight: surfaceFloor() })
    }
    if (deckPreset() || !state.autoClear) void positionCamera()
    else timer = setTimeout(() => void positionCamera(), 300)
  }
  const updateGround = async () => {
    const at = pos
    const request = ++groundRequest
    groundPending = true
    surfaceHeight = undefined
    clearTimeout(timer)
    ++token
    panel?.setNote('')
    refreshGroundLabel()
    const snapshot = await loadGroundSnapshot(terrain, at.lon, at.lat)
    if (request !== groundRequest || at !== pos) return false
    ground = snapshot.ground
    groundHeight = snapshot.ground.height ?? 0
    surfaceHeight = snapshot.surfaceHeight
    groundPending = false
    actions.setGround(snapshot.ground.height, snapshot.ground.detail)
    return true
  }
  const loadGround = async () => {
    if (!await updateGround()) return
    if (aerialPending) placeAerial()
    else if (adjustingEye) previewEye()
    else apply()
  }

  /** For the transition animation, place the camera above and in front of the target; do not apply the eye-level view. */
  const placeAerial = () => {
    eyeAnchor = undefined
    refreshGroundLabel()
    const eye = eyeHeightOf(state.floor)
    // Start outside the tower so it is visible before the descent.
    const aerial = deckWindow() ?? offsetLonLat(pos.lon, pos.lat, state.heading + 180, AERIAL_HEIGHT)
    viewer.camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(aerial.lon, aerial.lat, eye + AERIAL_HEIGHT),
      orientation: { heading: Cesium.Math.toRadians(state.heading), pitch: Cesium.Math.toRadians(-45), roll: 0 },
    })
    setCameraFov(viewer.camera, state.fov)
    markPlaced()
  }

  /**
 * Sync after the user moves the camera in Cesium (drag, wheel, etc.).
 * Use the new location as the current point (the minimap follows via the store); later slider changes use that location.
 * Do not move the camera; preserve its location and height, updating only the floor relative to the newly resolved ground.
   */
  let movedTimer: ReturnType<typeof setTimeout> | undefined
  /** Coalesce repeated moveEnd events (such as wheel input) and sync once after interaction stops. */
  const onUserMovedDebounced = () => {
    clearTimeout(movedTimer)
    movedTimer = setTimeout(() => void onUserMoved(), MOVED_DEBOUNCE_MS)
  }
  const onUserMoved = async () => {
    const c = viewer.camera.positionCartographic
    markPlaced()
    pos = { lon: Cesium.Math.toDegrees(c.longitude), lat: Cesium.Math.toDegrees(c.latitude) }
    const at = pos
    state.siteId = CUSTOM_ID
    state.floor = heightToFloor(c.height, groundHeight) // Use the previous ground height until the lookup below completes.
    panel?.sync({ siteId: state.siteId, floor: state.floor })
    publish()
    updateSun()
    eyeAnchor = undefined
    const pendingGround = updateGround()
    const request = token
    if (!await pendingGround) return
    if (request !== token) {
      if (adjustingEye) previewEye()
      else apply()
      return
    }
    const h = viewer.camera.positionCartographic.height
    state.floor = heightToFloor(h, groundHeight)
    panel?.sync({ floor: state.floor })
    actions.setFloor(state.floor, 'cesium')
    refreshGroundLabel()
    const camera = viewer.camera
    const orientation = { heading: camera.heading, pitch: camera.pitch, roll: camera.roll }
    const target = await resolveEyePosition(h, request)
    if (!target || target === at || request !== token) return
    camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(target.lon, target.lat, h),
      orientation,
    })
    markPlaced()
    refreshGroundLabel()
    viewer.scene.requestRender()
  }

  panel = createPanel(panelEl, state, (s, changed) => {
    const { tiles: wantedTiles, ...settings } = s
    Object.assign(state, settings)
    // Reflect panel changes in the store (origin: ui).
    if (changed === 'floor') actions.setFloor(state.floor, 'ui')
    else if (changed === 'heading') actions.setHeading(state.heading, 'ui')
    else if (changed === 'fov') actions.setFov(state.fov, 'ui')
    else if (changed === 'autoClear') actions.patch({ autoClear: state.autoClear })
    else if (changed === 'shadow') actions.patch({ shadow: state.shadow })
    else if (changed === 'date') actions.patch({ date: state.date })
    else if (changed === 'minutes') actions.patch({ minutes: state.minutes })
    if (changed === 'fov') {
      setCameraFov(viewer.camera, state.fov)
      viewer.scene.requestRender()
      return
    }
    if (changed === 'floor' || changed === 'heading') {
      if (!adjustingEye) panel?.setNote('')
      adjustingEye = true
      clearTimeout(timer)
      clearTimeout(movedTimer)
      ++token
      previewEye()
      return
    }
    if (changed === 'shadow') {
      setShadows(viewer, tiles.all(), state.shadow)
      return
    }
    if (changed === 'tiles') {
      panel?.setTilesBusy(true)
      panel?.setTilesMessage('Loading…')
      void tiles.set(wantedTiles).then((err) => {
        if (viewer.isDestroyed()) return
        if (!err && wantedTiles !== state.tiles) {
          clearance = undefined
          state.tiles = wantedTiles
          actions.patch({ tiles: state.tiles })
          setShadows(viewer, tiles.all(), state.shadow) // Apply the shadow settings to the new tiles.
          updateSun() // Update sunlight for the newly loaded tiles.
          if (!deckPreset() && state.autoClear) apply()
        }
        viewer.scene.requestRender() // Apply the visibility change.
        panel?.setTilesMessage(err ?? '')
        panel?.setTiles(state.tiles)
        panel?.setTilesBusy(false)
      })
      return
    }
    if (changed === 'date' || changed === 'minutes') {
      updateSun()
      return
    }
    if (changed === 'siteId') {
      const next = SITES.find((x) => x.id === s.siteId)
      if (next) {
        pos = { lon: next.lon, lat: next.lat }
        state.heading = next.heading
        state.floor = next.floor ?? FLOOR_RANGE.default // Use the location's initial floor, or the default if omitted.
        panel?.sync({ heading: state.heading, floor: state.floor })
      } // Selecting Custom keeps the latest custom location.
      publish()
      updateSun()
      void loadGround()
    } else apply()
  }, () => void loadGround(), () => {
    if (!adjustingEye) return
    adjustingEye = false
    apply()
  }, () => tiles.retryImagery())
  createUsageBox(panelEl)
  actions.patch({
    tiles: state.tiles,
    autoClear: state.autoClear,
    date: state.date,
    minutes: state.minutes,
    shadow: state.shadow,
  })
  publish()
  updateSun()
  // PLATEAU is also the fallback for Google; selecting PLATEAU never starts a Google session.
  panel?.setTilesMessage('Loading…')
  const wanted = state.tiles
  const err = await tiles.set(wanted)
  let message = err ?? ''
  if (err && wanted === 'google') {
    const fallbackErr = await tiles.set('plateau')
    message = fallbackErr
      ? `${err} / ${fallbackErr}`
      : `Showing PLATEAU because Google 3D Tiles could not load (${err})`
  }
  const shown = tiles.current()
  if (!shown) {
    viewer.destroy()
    cesiumEl.remove()
    panelEl.remove()
    throw new Error(message || 'Could not load the 3D data.')
  }
  state.tiles = shown
  actions.patch({ tiles: shown })
  setShadows(viewer, tiles.all(), state.shadow)
  updateSun()
  panel?.setTilesMessage(message)
  panel?.setTiles(state.tiles)
  if (!sight) await loadGround()

  if (import.meta.env.DEV) {
    viewer.scene.debugShowFramesPerSecond = true
    const w = window as unknown as { __viewer: typeof viewer; __measureFps: typeof measureFps }
    w.__viewer = viewer
    ;(w as unknown as { __Cesium: typeof Cesium }).__Cesium = Cesium
    w.__measureFps = measureFps
    ;(w as unknown as { __ground: (lon: number, lat: number) => Promise<number | undefined> }).__ground = (lon, lat) =>
      getTerrainHeight(terrain, lon, lat)
    ;(w as unknown as { __sunAzEl: typeof sunAzEl }).__sunAzEl = sunAzEl
  }

  const handle: SightHandle = {
    goTo(v, opts) {
      aerialPending = opts?.aerial === true
      const preset = presetAt(v.lng, v.lat, v.floor)
      pos = { lon: v.lng, lat: v.lat }
      state.siteId = preset?.id ?? CUSTOM_ID
      state.heading = v.heading
      state.floor = v.floor ?? preset?.floor ?? state.floor
      panel?.sync({ siteId: state.siteId, heading: state.heading, floor: state.floor })
      publish()
      updateSun()
      return loadGround()
    },
    async descend(durationSec = 1.4) {
      aerialPending = false
      clearTimeout(timer)
      const request = ++token
      const height = eyeHeightOf(state.floor)
      const destination = await resolveEyePosition(height, request)
      if (!destination || request !== token) return
      return new Promise<void>((resolve) => {
        const done = () => {
          eyeAnchor = pos
          markPlaced()
          refreshGroundLabel()
          resolve()
        }
        viewer.camera.flyTo({
          destination: Cesium.Cartesian3.fromDegrees(destination.lon, destination.lat, height),
          orientation: { heading: Cesium.Math.toRadians(state.heading), pitch: 0, roll: 0 },
          duration: durationSec,
          easingFunction: Cesium.EasingFunction.QUADRATIC_IN_OUT,
          complete: done,
          cancel: done,
        })
      })
    },
    whenTilesLoaded(timeoutMs, { signal, allowPartial, stallMs } = {}) {
      const active = tiles.activeTileset()
      if (signal?.aborted) return Promise.resolve('cancelled')
      if (!active || tiles.hasFailed(active)) return Promise.resolve('failed')
      return new Promise((resolve) => {
        const t0 = performance.now()
        let lastProgress = t0
        let hasVisibleTiles = false
        let poll: ReturnType<typeof setTimeout>
        const finish = (result: TileReadiness) => {
          clearTimeout(poll)
          remove()
          removeVisible?.()
          removeProgress?.()
          signal?.removeEventListener('abort', cancel)
          resolve(result)
        }
        const cancel = () => finish('cancelled')
        const remove = active.tileFailed.addEventListener(() => finish('failed'))
        const removeVisible = allowPartial ? active.tileVisible.addEventListener(() => { hasVisibleTiles = true }) : undefined
        const removeProgress = stallMs ? active.tileLoad.addEventListener(() => { lastProgress = performance.now() }) : undefined
        signal?.addEventListener('abort', cancel, { once: true })
        const check = () => {
          if (active !== tiles.activeTileset()) finish('cancelled')
          else if (active.tilesLoaded) finish('ready')
          else if (performance.now() - t0 >= timeoutMs) finish(hasVisibleTiles ? 'ready' : 'timeout')
          else if (stallMs && performance.now() - lastProgress >= stallMs) finish('timeout')
          else poll = setTimeout(check, 200)
        }
        // Wait for the tileset to update for the new camera before reading tilesLoaded.
        poll = setTimeout(check, 300)
      })
    },
    onTilesLoaded(signal, onReady) {
      const active = tiles.activeTileset()
      if (!active || signal.aborted) return
      const stop = () => {
        remove()
        signal.removeEventListener('abort', stop)
      }
      const ready = () => {
        stop()
        if (active === tiles.activeTileset() && !tiles.hasFailed(active)) onReady()
      }
      const remove = active.allTilesLoaded.addEventListener(ready)
      signal.addEventListener('abort', stop, { once: true })
      if (active.tilesLoaded) ready()
    },
    async reloadTiles(signal) {
      await tiles.reload(signal)
      if (signal.aborted || viewer.isDestroyed()) return
      clearance = undefined
      setShadows(viewer, tiles.all(), state.shadow)
      updateSun()
    },
    getView: () => ({ lat: pos.lat, lng: pos.lon, heading: state.heading, floor: state.floor }),
    pause() {
      clearTimeout(timer)
      clearTimeout(movedTimer)
      adjustingEye = false
      ++token
      clearance = undefined
      viewer.useDefaultRenderLoop = false
    },
    resume() {
      viewer.useDefaultRenderLoop = true
      viewer.resize()
      viewer.scene.requestRender()
    },
    destroy() {
      clearTimeout(timer)
      clearTimeout(movedTimer)
      ++token
      ++groundRequest
      unsubscribe()
      viewer.destroy()
      cesiumEl.remove()
      panelEl.remove()
    },
  }

  // Apply updates from Mapbox (minimap, etc.). Ignore updates from cesium/ui to prevent loops.
  const unsubscribe = store.subscribe((s) => {
    if (s.origin !== 'mapbox' || s.mode !== 'sight') return
    if (s.lat !== pos.lat || s.lng !== pos.lon) {
      void handle.goTo({ lat: s.lat, lng: s.lng, heading: s.heading, floor: s.floor })
    } else if (s.heading !== state.heading || s.floor !== state.floor) {
      state.heading = s.heading
      state.floor = s.floor
      panel?.sync({ heading: state.heading, floor: state.floor })
      apply()
    }
  })
  // Reflect heading and location changes from Cesium mouse interaction in the store and panel.
  viewer.camera.moveEnd.addEventListener(() => {
    if (store.getState().mode !== 'sight') return
    const cameraHeading = viewer.camera.heading
    if (Math.abs(Cesium.Math.negativePiToPi(cameraHeading - lastCameraHeading)) > Cesium.Math.EPSILON7) {
      lastCameraHeading = cameraHeading
      const h = normalizeHeading(Cesium.Math.toDegrees(cameraHeading))
      const diff = Math.abs(Cesium.Math.negativePiToPi(cameraHeading - Cesium.Math.toRadians(state.heading)))
      if (diff >= Cesium.Math.toRadians(0.5)) {
        state.heading = Math.round(h) % 360
        actions.setHeading(state.heading, 'cesium')
        panel?.sync({ heading: state.heading })
      }
    }
    // Location and height. If this matches the programmatically placed position (placedAt), only heading changed; do nothing.
    if (Cesium.Cartesian3.distance(viewer.camera.positionWC, placedAt) > MOVED_EPS_M) onUserMovedDebounced()
  })
  return handle
}
