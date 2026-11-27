// Mapbox ↔ Cesium 共有状態。Cesium 非依存 (初期バンドルに入る)。
import { createStore } from 'zustand/vanilla'
import { FLOOR_RANGE, FOV_RANGE } from '../config'
import { env } from '../env'
import { clampFloor, floorToEllipsoidHeight } from '../utils/elevation'
import { normalizeHeading } from '../utils/geo'

export type ViewMode = 'explore' | 'transitioning' | 'sight'
/** 書き込み元。購読側は自分が origin のときは書き戻さない (更新ループ防止) */
export type Origin = 'mapbox' | 'cesium' | 'ui'

export interface SightState {
  // 共有 (単一の真実)
  lat: number
  lng: number
  floor: number
  heading: number
  pitch: number // 現状は 0 固定
  fov: number
  // モード・ロード
  mode: ViewMode
  cesiumStatus: 'idle' | 'loading' | 'ready' | 'error'
  cesiumError?: string
  // 導出 (resolveGround の結果から更新)
  groundHeight: number | null
  groundNote: string
  eyeHeight: number | null
  // Sight 内設定 (単体版から引き継ぎ)
  tiles: 'google' | 'plateau'
  autoClear: boolean
  date: string
  minutes: number
  shadow: boolean
  // 探索側
  selected?: { lat: number; lng: number; label?: string; source: 'search' | 'click' | 'preset' }
  /** 直近の更新元 */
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

  /** 階数または地面高が変わったら eyeHeight を再計算 */
  const withEye = (s: SightState, patch: Partial<SightState>): Partial<SightState> => {
    const n = { ...s, ...patch }
    return { ...patch, eyeHeight: n.groundHeight === null ? null : floorToEllipsoidHeight(n.floor, n.groundHeight) }
  }

  const actions = {
    /** 視点位置の変更。地面高は未解決に戻す (呼び出し側が resolveGround → setGround) */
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
    setGround(height: number, note: string) {
      set((s) => withEye(s, { groundHeight: height, groundNote: note }))
    },
    select(selected: NonNullable<SightState['selected']>) {
      set({ selected, origin: 'mapbox' })
    },
    /** 探索 → 眺望。実際のロード/遷移は AppShell が mode を見て進める */
    enterSight(t: { lat: number; lng: number; heading: number; floor?: number }) {
      set((s) => ({
        ...withEye(s, { lat: t.lat, lng: t.lng, heading: normalizeHeading(t.heading), groundHeight: null }),
        ...(t.floor !== undefined ? { floor: clampFloor(t.floor) } : {}),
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
