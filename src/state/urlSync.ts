// 共有リンク: #sight=<lat>,<lng>,<floor>,<heading>。Sight Mode 中の視点を URL に反映し、開いたときに復元する。
import { FLOOR_RANGE } from '../config'
import type { SightStore } from './store'

const PREFIX = '#sight='

export interface SightLink {
  lat: number
  lng: number
  floor: number
  heading: number
}

export function formatSightHash(v: SightLink): string {
  return `${PREFIX}${v.lat.toFixed(6)},${v.lng.toFixed(6)},${v.floor},${Math.round(v.heading) % 360}`
}

/** 不正な値 (範囲外・数値でない・要素数違い) は null。floor は範囲内に収める必要はなく、範囲外なら無効 */
export function parseSightHash(hash: string): SightLink | null {
  if (!hash.startsWith(PREFIX)) return null
  const parts = hash.slice(PREFIX.length).split(',')
  if (parts.length !== 4) return null
  const [lat, lng, floor, heading] = parts.map((p) => (p.trim() === '' ? NaN : Number(p)))
  if (![lat, lng, floor, heading].every(Number.isFinite)) return null
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
  if (!Number.isInteger(floor) || floor < FLOOR_RANGE.min || floor > FLOOR_RANGE.max) return null
  return { lat, lng, floor, heading: ((heading % 360) + 360) % 360 }
}

/** store の変化を URL へ反映する (履歴は増やさない)。Sight を出たらハッシュを消す */
export function createUrlSync({ store }: SightStore) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const clear = () => history.replaceState(null, '', location.pathname + location.search)
  return store.subscribe((s, prev) => {
    if (s.mode === 'sight') {
      clearTimeout(timer)
      timer = setTimeout(() => {
        const cur = store.getState()
        if (cur.mode === 'sight') history.replaceState(null, '', formatSightHash(cur))
      }, 300) // スライダー操作中の連続更新をまとめる
    } else if (s.mode === 'explore' && prev.mode === 'sight') {
      clearTimeout(timer)
      if (location.hash.startsWith(PREFIX)) clear()
    }
  })
}
