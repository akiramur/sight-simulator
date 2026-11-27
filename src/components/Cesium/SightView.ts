import '../../styles/main.css'
import * as Cesium from 'cesium'
import { findPreset, FLOOR_RANGE, FOV_RANGE, SITES } from '../../config'
import { createViewer } from '../../core/viewer'
import { getTerrainHeight, resolveGroundHeight } from '../../core/groundHeight'
import { setEye } from '../../core/eyeCamera'
import { findClearOffset, offsetLonLat } from '../../core/clearance'
import { hideOwnBuilding } from '../../core/ownBuilding'
import { applySun, brightnessFromElevation, sunAzEl } from '../../core/sun'
import { setShadows } from '../../core/shadows'
import { createTilesManager } from '../../core/tiles'
import { floorToHeight } from '../../core/eyeCamera'
import { createSightStore, type SightStore } from '../../state/store'
import { heightToFloor, liftAboveSurface } from '../../utils/elevation'
import { normalizeHeading } from '../../utils/geo'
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

export interface SightHandle {
  /** Move the viewpoint to a location and heading; treat it as a preset if coordinates match one. */
  goTo(v: SightEntry, opts?: { aerial?: boolean }): Promise<void>
  /** Descend from the aerial position (after goTo with aerial) to eye level; resolves when complete. */
  descend(durationSec?: number): Promise<void>
  /** Wait for visible tiles to load, stopping after timeoutMs. */
  whenTilesLoaded(timeoutMs?: number): Promise<void>
  /** Current viewpoint, used when returning to Mapbox. */
  getView(): { lat: number; lng: number; heading: number; floor: number }
  /** Stop rendering while exploring; keep the Viewer for reuse. */
  pause(): void
  resume(): void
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
  // Height of rendered terrain (World Terrain). PLATEAU renders a globe, so use this lower bound to keep low-floor cameras above terrain.
  let surfaceHeight: number | undefined
  const surfaceFloor = () => (state.tiles === 'plateau' ? surfaceHeight : undefined)
  /** Convert floor to camera ellipsoid height, keeping it above rendered terrain in PLATEAU mode. */
  const eyeHeightOf = (floor: number) => liftAboveSurface(floorToHeight(floor, groundHeight), surfaceFloor())
  const fetchSurface = async (lon: number, lat: number): Promise<number | undefined> => {
    if (!terrain) return undefined
    try {
      return await getTerrainHeight(terrain, lon, lat)
    } catch {
    return undefined // No lower bound if sampling fails, as before.
    }
  }
  const tiles = createTilesManager(viewer, terrain)

  let panel: PanelHandle | undefined
  /** Display ground-to-eye ellipsoid height; include any lift applied to match PLATEAU terrain. */
  const refreshGroundLabel = () => {
    const s = store.getState()
    if (s.eyeHeight === null) return
    const placed = eyeHeightOf(state.floor)
    const lift = placed - s.eyeHeight
    const note = lift > 0.05 ? `（PLATEAU の地形より低いため +${lift.toFixed(1)}m 持ち上げ）` : ''
    panel?.setGround(`${s.groundNote} → 目線 楕円体高 ${placed.toFixed(1)}m${note}`)
  }
  const updateSun = () => {
    const site = here()
    const time = applySun(viewer, state.date, state.minutes)
    const { azimuth, elevation } = sunAzEl(site.lon, site.lat, time)
    panel?.setSun(azimuth, elevation)
    tiles.shader()?.setUniform('u_brightness', brightnessFromElevation(elevation))
    viewer.scene.requestRender()
  }
  // Last position retained while Google's clearance check runs; updated by the result and cleared when location changes.
  let held: { siteId: string; lon: number; lat: number } | undefined
  let token = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let aerialPending = false // While true, place the camera at the aerial position after resolving ground height.
  // Position after programmatic camera placement. A different camera.moveEnd position indicates user movement in Cesium.
  let placedAt = Cesium.Cartesian3.clone(viewer.camera.positionWC)
  const markPlaced = () => {
    placedAt = Cesium.Cartesian3.clone(viewer.camera.positionWC, placedAt)
  }
  const place = (s: Parameters<typeof setEye>[1]) => {
    setEye(viewer, s)
    markPlaced()
    viewer.scene.requestRender() // In requestRenderMode, apply changes beyond camera movement, such as FOV.
  }
  const apply = () => {
    refreshGroundLabel()
    const site = here()
    const base = { lon: site.lon, lat: site.lat, groundHeight, ...state, surfaceHeight: surfaceFloor() }
    const useHeld = state.tiles === 'google' && state.autoClear && held?.siteId === site.id
    // While checking, keep the previous position and change only the heading to avoid a brief blank view inside a building.
    place(useHeld ? { ...base, lon: held!.lon, lat: held!.lat } : base)
    clearTimeout(timer)
    const my = ++token
    const plateau = state.tiles === 'plateau' ? tiles.plateau() : undefined
    if (plateau) {
      held = undefined
      // PLATEAU stores buildings separately, so hide only the building containing the camera and view from the original coordinates.
      panel?.setNote('建物の内外を判定中…')
      timer = setTimeout(async () => {
        const n = await hideOwnBuilding(viewer, plateau, site.lon, site.lat, eyeHeightOf(state.floor))
      viewer.scene.requestRender() // Apply visibility (style) changes.
        if (my !== token) return
        panel?.setNote(n === 0 ? '建物の外側（非表示なし）' : `カメラのある建物 ${n} 棟を非表示`)
      }, 300)
      return
    }
    if (!state.autoClear) {
      held = undefined
      panel?.setOffset(0)
      return
    }
    panel?.setOffset(0, true)
    // Debounce repeated checks while sliders move and discard stale results.
    timer = setTimeout(async () => {
      const h = floorToHeight(state.floor, groundHeight)
      const off = await findClearOffset(viewer, site.lon, site.lat, h, state.heading)
      if (my !== token) return
      panel?.setOffset(off)
      const p = offsetLonLat(site.lon, site.lat, state.heading, off ?? 0)
      held = off === null ? undefined : { siteId: site.id, ...p }
      if (off) place({ ...base, forwardOffset: off })
    else place(base) // Use the original coordinates if no push-out is needed or possible.
    }, 300)
  }
  const loadGround = async () => {
    const site = here()
    const at = pos
    const [g, surface] = await Promise.all([
      resolveGroundHeight(terrain, site.lon, site.lat),
      fetchSurface(site.lon, site.lat),
    ])
    if (at !== pos) return // The location changed while data was loading.
    groundHeight = g.height
    surfaceHeight = surface
    actions.setGround(g.height, g.detail) // The store derives eyeHeight; the subscription below updates the display.
    if (aerialPending) placeAerial()
    else apply()
  }
  /** For the transition animation, place the camera above and in front of the target; do not apply the eye-level view. */
  const placeAerial = () => {
    const eye = eyeHeightOf(state.floor)
    const back = offsetLonLat(pos.lon, pos.lat, state.heading + 180, AERIAL_HEIGHT)
    viewer.camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(back.lon, back.lat, eye + AERIAL_HEIGHT),
      orientation: { heading: Cesium.Math.toRadians(state.heading), pitch: Cesium.Math.toRadians(-45), roll: 0 },
    })
    const f = viewer.camera.frustum
    if (f instanceof Cesium.PerspectiveFrustum) f.fov = Cesium.Math.toRadians(state.fov)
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
    state.floor = heightToFloor(c.height, groundHeight) // Use the previous ground height; resolve it again below.
    held = undefined
    panel?.sync({ siteId: state.siteId, floor: state.floor })
    publish()
    updateSun()
    const [g, surface] = await Promise.all([
      resolveGroundHeight(terrain, at.lon, at.lat),
      fetchSurface(at.lon, at.lat),
    ])
    if (at !== pos) return // The camera moved again or the location changed during resolution.
    groundHeight = g.height
    surfaceHeight = surface
    actions.setGround(g.height, g.detail)
    const h = viewer.camera.positionCartographic.height
    state.floor = heightToFloor(h, groundHeight)
    panel?.sync({ floor: state.floor })
    actions.setFloor(state.floor, 'cesium')
    const plateau = state.tiles === 'plateau' ? tiles.plateau() : undefined
    if (plateau) {
      panel?.setNote('建物の内外を判定中…')
      const n = await hideOwnBuilding(viewer, plateau, at.lon, at.lat, h)
      viewer.scene.requestRender()
      if (at === pos) panel?.setNote(n === 0 ? '建物の外側（非表示なし）' : `カメラのある建物 ${n} 棟を非表示`)
    }
  }

  panel = createPanel(panelEl, state, (s, changed) => {
    Object.assign(state, s)
    // Reflect panel changes in the store (origin: ui).
    if (changed === 'floor') actions.setFloor(state.floor, 'ui')
    else if (changed === 'heading') actions.setHeading(state.heading, 'ui')
    else if (changed === 'fov') actions.setFov(state.fov, 'ui')
    else if (changed === 'tiles') actions.patch({ tiles: state.tiles })
    else if (changed === 'autoClear') actions.patch({ autoClear: state.autoClear })
    else if (changed === 'shadow') actions.patch({ shadow: state.shadow })
    else if (changed === 'date') actions.patch({ date: state.date })
    else if (changed === 'minutes') actions.patch({ minutes: state.minutes })
    if (changed === 'shadow') {
      setShadows(viewer, tiles.all(), state.shadow)
      return
    }
    if (changed === 'tiles') {
      panel?.setTilesMessage('読み込み中…')
      void tiles.set(state.tiles).then((err) => {
        if (err) {
          state.tiles = tiles.current() ?? state.tiles // Revert to the previous dataset on failure.
          actions.patch({ tiles: state.tiles })
        }
        if (!err) {
          setShadows(viewer, tiles.all(), state.shadow) // Apply shadow settings to the newly loaded tiles too.
          updateSun() // Apply brightness to newly loaded Google tiles too.
        }
        viewer.scene.requestRender() // Apply the visibility change.
        panel?.setTilesMessage(err ?? '')
        panel?.setTiles(state.tiles)
        apply()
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
      } // If 'custom' is selected manually, keep the most recent arbitrary location.
      held = undefined
      publish()
      updateSun()
      void loadGround()
    } else apply()
  })
  createUsageBox(panelEl)
  actions.patch({
    tiles: state.tiles,
    autoClear: state.autoClear,
    date: state.date,
    minutes: state.minutes,
    shadow: state.shadow,
  })
  publish()
  store.subscribe((s, prev) => {
    // Update the displayed eye-level ellipsoid height when floor or ground height changes.
    if (s.eyeHeight !== null && s.eyeHeight !== prev.eyeHeight) refreshGroundLabel()
  })
  updateSun()
  // Load the selected dataset (create Google tiles only when needed). Fall back to the other dataset on failure,
  // for example to PLATEAU after a Google 429. Sight Mode still opens if both fail.
  panel?.setTilesMessage('読み込み中…')
  const wanted = state.tiles
  const label = (t: 'google' | 'plateau') => (t === 'plateau' ? 'PLATEAU' : 'Google')
  const err = await tiles.set(wanted)
  let message = ''
  if (err) {
    const other = wanted === 'plateau' ? 'google' : 'plateau'
    const fallbackErr = await tiles.set(other)
    message = fallbackErr
      ? `${err} / ${fallbackErr}`
      : `${label(wanted)} を読み込めなかったため ${label(other)} で表示しています (${err})`
  }
  const shown = tiles.current()
  if (shown) {
    state.tiles = shown
    actions.patch({ tiles: shown })
    setShadows(viewer, tiles.all(), state.shadow)
    updateSun() // The brightness shader has no target until Google tiles are created.
  }
  panel?.setTilesMessage(message)
  panel?.setTiles(state.tiles)
  await loadGround()

  if (import.meta.env.DEV) {
    viewer.scene.debugShowFramesPerSecond = true
    const w = window as unknown as { __viewer: typeof viewer; __measureFps: typeof measureFps }
    w.__viewer = viewer
    ;(w as unknown as { __Cesium: typeof Cesium }).__Cesium = Cesium
    w.__measureFps = measureFps
    ;(w as unknown as { __ground: (lon: number, lat: number) => Promise<number> }).__ground = (lon, lat) =>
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
      held = undefined
      panel?.sync({ siteId: state.siteId, heading: state.heading, floor: state.floor })
      publish()
      updateSun()
      return loadGround()
    },
    descend(durationSec = 1.4) {
      aerialPending = false
      clearTimeout(timer)
      return new Promise<void>((resolve) => {
        const done = () => {
          apply() // Resume normal processing, including wall clearance checks, after descent.
          resolve()
        }
        viewer.camera.flyTo({
          destination: Cesium.Cartesian3.fromDegrees(pos.lon, pos.lat, eyeHeightOf(state.floor)),
          orientation: { heading: Cesium.Math.toRadians(state.heading), pitch: 0, roll: 0 },
          duration: durationSec,
          easingFunction: Cesium.EasingFunction.QUADRATIC_IN_OUT,
          complete: done,
          cancel: done,
        })
      })
    },
    whenTilesLoaded(timeoutMs = 6000) {
      return new Promise<void>((resolve) => {
        const t0 = performance.now()
        const check = () => {
          const sets = tiles.all()
          const ready = sets.length === 0 || sets.every((t) => t.allTilesLoaded)
          if (ready || performance.now() - t0 > timeoutMs) resolve()
          else setTimeout(check, 200)
        }
        // The previous "loaded" state remains briefly after moving, so wait at least 300ms before checking.
        setTimeout(check, 300)
      })
    },
    getView: () => ({ lat: pos.lat, lng: pos.lon, heading: state.heading, floor: state.floor }),
    pause() {
      viewer.useDefaultRenderLoop = false
    },
    resume() {
      viewer.useDefaultRenderLoop = true
      viewer.resize()
      viewer.scene.requestRender()
    },
  }

  // Apply updates from Mapbox (minimap, etc.). Ignore updates from cesium/ui to prevent loops.
  store.subscribe((s) => {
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
    const h = normalizeHeading(Cesium.Math.toDegrees(viewer.camera.heading))
    const diff = Math.abs(((h - state.heading + 540) % 360) - 180)
    if (diff >= 0.5) {
      state.heading = Math.round(h) % 360
      actions.setHeading(state.heading, 'cesium')
      panel?.sync({ heading: state.heading })
    }
    // Location and height. If this matches the programmatically placed position (placedAt), only heading changed; do nothing.
    if (Cesium.Cartesian3.distance(viewer.camera.positionWC, placedAt) > MOVED_EPS_M) onUserMovedDebounced()
  })
  return handle
}
