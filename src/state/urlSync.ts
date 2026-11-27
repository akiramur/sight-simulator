// Share links use #sight=<lat>,<lng>,<floor>,<heading>. Keep the Sight Mode viewpoint in the URL and restore it on load.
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

/** Return null for invalid values (out of range, non-numeric, or wrong number of fields). Floor values outside the allowed range are invalid. */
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

/** Reflect store changes in the URL without adding history entries. Clear the hash when leaving Sight Mode. */
export function createUrlSync({ store }: SightStore) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const clear = () => history.replaceState(null, '', location.pathname + location.search)
  return store.subscribe((s, prev) => {
    if (s.mode === 'sight') {
      clearTimeout(timer)
      timer = setTimeout(() => {
        const cur = store.getState()
        if (cur.mode === 'sight') history.replaceState(null, '', formatSightHash(cur))
}, 300) // Coalesce repeated updates while the slider is moving.
    } else if (s.mode === 'explore' && prev.mode === 'sight') {
      clearTimeout(timer)
      if (location.hash.startsWith(PREFIX)) clear()
    }
  })
}
