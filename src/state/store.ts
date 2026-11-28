// Shared state for Mapbox and Cesium. This module does not depend on Cesium and is included in the initial bundle.
import { createStore } from 'zustand/vanilla'
import { FLOOR_RANGE, FOV_RANGE } from '../config'
import { env } from '../env'
import { clampFloor, floorToEllipsoidHeight } from '../utils/elevation'
import { normalizeHeading } from '../utils/geo'

export type ViewMode = 'explore' | 'transitioning' | 'sight'
/** Update origin. Subscribers do not write back their own updates, preventing loops. */
export type Origin = 'mapbox' | 'cesium' | 'ui'

export interface SightState {
  // Shared state (single source of truth).
  lat: number
  lng: number
  floor: number
  heading: number
  pitch: number // Currently fixed at 0.
  fov: number
  // Mode and loading state.
  mode: ViewMode
  cesiumStatus: 'idle' | 'loading' | 'ready' | 'error'
  cesiumError?: string
  // Derived values (updated by resolveGround).
  groundHeight: number | null
  groundNote: string
  eyeHeight: number | null
  // Sight Mode settings (also used by the standalone entry).
  tiles: 'google' | 'plateau'
  autoClear: boolean
  date: string
  minutes: number
  shadow: boolean
  // Explore state.
  selected?: { lat: number; lng: number; label?: string; source: 'search' | 'click' | 'preset' }
  /** Most recent update origin. */
  origin: Origin
}

export const isSightMode = (s: SightState) => s.mode === 'sight'

const initial: SightState = {
  lat: 35.6812,
  lng: 139.7671,
  floor: FLOOR_RANGE.default,
  heading: 270,
  pitch: 0,
  fov: FOV_RANGE.default,
  mode: 'explore',
  cesiumStatus: 'idle',
  groundHeight: null,
  groundNote: '',
  eyeHeight: null,
  tiles: env.sightDefaultTiles,
  autoClear: true,
  date: '',
  minutes: 12 * 60,
  shadow: false,
  origin: 'ui',
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

export function createSightStore(overrides: Partial<SightState> = {}) {
  const store = createStore<SightState>(() => ({ ...initial, ...overrides }))
  const set = store.setState

  /** Recalculate eyeHeight when the floor or ground height changes. */
  const withEye = (s: SightState, patch: Partial<SightState>): Partial<SightState> => {
    const n = { ...s, ...patch }
    return { ...patch, eyeHeight: n.groundHeight === null ? null : floorToEllipsoidHeight(n.floor, n.groundHeight) }
  }

  const actions = {
    /** Change the viewpoint and clear the resolved ground height; the caller must run resolveGround → setGround. */
    setPosition(lat: number, lng: number, origin: Origin) {
      set((s) => ({ ...withEye(s, { lat, lng, groundHeight: null }), origin }))
    },
    setFloor(floor: number, origin: Origin = 'ui') {
      set((s) => ({ ...withEye(s, { floor: clampFloor(floor) }), origin }))
    },
    setHeading(heading: number, origin: Origin = 'ui') {
      set({ heading: normalizeHeading(heading), origin })
    },
    setFov(fov: number, origin: Origin = 'ui') {
      set({ fov: clamp(fov, FOV_RANGE.min, FOV_RANGE.max), origin })
    },
    setGround(height: number | null, note: string) {
      set((s) => withEye(s, { groundHeight: height, groundNote: note }))
    },
    select(selected: NonNullable<SightState['selected']>) {
      set({ selected, origin: 'mapbox' })
    },
    /** Switch from Explore to Sight. AppShell performs the actual loading and transition based on mode. */
    enterSight(t: { lat: number; lng: number; heading: number; floor?: number }) {
      set((s) => ({
        ...withEye(s, {
          lat: t.lat,
          lng: t.lng,
          heading: normalizeHeading(t.heading),
          groundHeight: null,
          ...(t.floor !== undefined ? { floor: clampFloor(t.floor) } : {}),
        }),
        mode: 'transitioning',
        origin: 'mapbox',
      }))
    },
    setMode(mode: ViewMode) {
      set({ mode })
    },
    setCesiumStatus(cesiumStatus: SightState['cesiumStatus'], cesiumError?: string) {
      set({ cesiumStatus, cesiumError })
    },
    exitSight(pos?: { lat: number; lng: number; heading: number }, origin: Origin = 'cesium') {
      set({ ...(pos ? { ...pos, heading: normalizeHeading(pos.heading) } : {}), mode: 'explore', origin })
    },
    patch(p: Partial<Pick<SightState, 'tiles' | 'autoClear' | 'date' | 'minutes' | 'shadow'>>) {
      set({ ...p, origin: 'ui' })
    },
  }
  return { store, actions }
}

export type SightStore = ReturnType<typeof createSightStore>
