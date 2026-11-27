import type * as Cesium from 'cesium'

/**
 * タイル読み込みの計測 (S6)。時刻は performance.now() = ナビゲーション開始からの経過ms。
 * - initialMs: 最初の視点に必要なタイルが揃った (initialTilesLoaded)
 * - allMs: 視界内の全タイルが揃った最初の時刻 (allTilesLoaded)
 * - events: allTilesLoaded が発火した全時刻 (視点変更後の再読み込み完了を含む)
 */
export interface TilePerf {
  initialMs?: number
  allMs?: number
  events: number[]
}

export const tilePerf: TilePerf = { events: [] }

export function trackTileset(tileset: Cesium.Cesium3DTileset): void {
  tileset.initialTilesLoaded.addEventListener(() => {
    tilePerf.initialMs = Math.round(performance.now())
    console.info(`[perf] initialTilesLoaded ${tilePerf.initialMs}ms`)
  })
  tileset.allTilesLoaded.addEventListener(() => {
    const t = Math.round(performance.now())
    tilePerf.allMs ??= t
    tilePerf.events.push(t)
    console.info(`[perf] allTilesLoaded ${t}ms`)
  })
  if (import.meta.env.DEV) (window as unknown as { __perf: TilePerf }).__perf = tilePerf
}

/** rAF 間隔から fps 統計を取る。durationMs 間の平均 fps と下位5%フレームの fps を返す */
export function measureFps(durationMs: number, onFrame?: (t: number) => void) {
  return new Promise<{ avgFps: number; p5Fps: number; frames: number }>((resolve) => {
    const deltas: number[] = []
    let last = performance.now()
    const start = last
    const tick = (now: number) => {
      deltas.push(now - last)
      last = now
      onFrame?.(now - start)
      if (now - start < durationMs) requestAnimationFrame(tick)
      else {
        const sorted = [...deltas].sort((a, b) => a - b)
        const worst5 = sorted[Math.floor(sorted.length * 0.95)] ?? 0
        const total = deltas.reduce((s, d) => s + d, 0)
        resolve({
          avgFps: Math.round((deltas.length / total) * 1000 * 10) / 10,
          p5Fps: worst5 ? Math.round((1000 / worst5) * 10) / 10 : 0,
          frames: deltas.length,
        })
      }
    }
    requestAnimationFrame(tick)
  })
}
