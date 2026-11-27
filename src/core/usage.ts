/**
 * Browser-side API usage tracker.
 * Count billable requests and append them to logs/usage-log.jsonl via the dev server.
 * See pricing.ts for pricing and aggregation logic.
 *
 * - Google Map Tiles API (Photorealistic 3D Tiles) is assumed to bill per root tileset request.
 * - For Cesium ion, count requests to the cesium.com domain only (billing depends on the plan).
 */
import type { Summary } from './pricing'

export interface UsageCounts {
  googleRoot: number
  googleTile: number
  ionRequests: number
}

const empty = (): UsageCounts => ({ googleRoot: 0, googleTile: 0, ionRequests: 0 })

// Session ID: page load time in local time, which distinguishes sessions without a task name.
const pad = (n: number) => String(n).padStart(2, '0')
const now = new Date()
export const SESSION_ID = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`

let pending = empty() // Unsent increments.

function classify(url: string): keyof UsageCounts | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (u.hostname === 'tile.googleapis.com') {
    return u.pathname.endsWith('/v1/3dtiles/root.json') ? 'googleRoot' : 'googleTile'
  }
  if (u.hostname.endsWith('cesium.com')) return 'ionRequests'
  return null
}

/** Write pending increments to the log; resolves when done or when no write is needed. */
export function flushUsage(useBeacon = false): Promise<void> {
  if (!pending.googleRoot && !pending.googleTile && !pending.ionRequests) return Promise.resolve()
  const body = JSON.stringify({ ts: new Date().toISOString(), session: SESSION_ID, ...pending })
  pending = empty()
  if (useBeacon && navigator.sendBeacon) {
    navigator.sendBeacon('/__usage', body)
    return Promise.resolve()
  }
  return fetch('/__usage', { method: 'POST', body, keepalive: true })
    .then(() => undefined)
    .catch(() => undefined)
}

/** Cumulative total from the full log, or null outside the dev server. */
export async function fetchSummary(): Promise<Summary | null> {
  if (!import.meta.env.DEV) return null
  try {
    await flushUsage()
    const res = await fetch('/__usage/summary')
    return res.ok ? ((await res.json()) as Summary) : null
  } catch {
    return null
  }
}

export function startUsageTracking(): void {
if (!import.meta.env.DEV) return // The /__usage endpoint is dev-only; production does not track or send usage.
  const handle = (entry: PerformanceEntry) => {
    const kind = classify(entry.name)
    if (!kind) return
    pending[kind]++
  }
  new PerformanceObserver((list) => list.getEntries().forEach(handle)).observe({
    type: 'resource',
    buffered: true,
  })
  setInterval(() => void flushUsage(), 10_000)
  addEventListener('pagehide', () => void flushUsage(true))
}
