import type * as Cesium from 'cesium'

/**
 * Tile loading measurements (S6). Times use performance.now(), milliseconds since navigation start.
 * - initialMs: time when tiles for the initial viewpoint are ready (initialTilesLoaded)
 * - allMs: first time all tiles in view are ready (allTilesLoaded)
 * - events: every allTilesLoaded time, including reloads after viewpoint changes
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

/** Calculate FPS statistics from rAF intervals; return average FPS and the 5th-percentile frame rate over durationMs. */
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
