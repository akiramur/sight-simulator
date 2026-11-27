/**
 * API 利用量トラッカー (ブラウザ側)。
 * 課金単位のリクエスト数を数え、dev サーバー経由で logs/usage-log.jsonl に追記する。
 * 料金・集計ロジックは pricing.ts を参照。
 *
 * - Google Map Tiles API (Photorealistic 3D Tiles) は「root tileset リクエスト」を課金単位と想定。
 * - Cesium ion は cesium.com ドメインへのリクエスト数のみ数える (課金はプラン依存)。
 */
import type { Summary } from './pricing'

export interface UsageCounts {
  googleRoot: number
  googleTile: number
  ionRequests: number
}

const empty = (): UsageCounts => ({ googleRoot: 0, googleTile: 0, ionRequests: 0 })

// セッションID: ページ読み込み時刻 (ローカル時刻)。作業名を付けなくても時刻で区別できる。
const pad = (n: number) => String(n).padStart(2, '0')
const now = new Date()
export const SESSION_ID = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`

let pending = empty() // 未送信の差分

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

/** 未送信の差分をログへ送る。送信完了(または不要)で resolve */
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

/** これまでの積算 (ログ全体の集計)。dev サーバー以外では null */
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
  if (!import.meta.env.DEV) return // 記録先 (/__usage) は dev サーバー専用。本番では計測も送信もしない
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
