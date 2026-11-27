// Lazy-load Cesium and Google 3D Tiles dependencies once, on the first entry into Sight Mode.
// This file must not statically import Cesium; only SightView, loaded dynamically, depends on it.
type SightViewModule = typeof import('../components/Cesium/SightView')

let loading: Promise<SightViewModule> | undefined

export function loadSightView(): Promise<SightViewModule> {
  // Dev only: simulate a failure to check the UI (window.__failSightLoad = true). Removed from production builds.
  if (import.meta.env.DEV && (window as unknown as { __failSightLoad?: boolean }).__failSightLoad) {
    return Promise.reject(new Error('simulated load failure'))
  }
  loading ??= import('../components/Cesium/SightView').catch((e) => {
    loading = undefined // Allow another attempt after a failure.
    throw e
  })
  return loading
}
