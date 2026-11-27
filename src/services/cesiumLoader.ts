// Cesium (と Google 3D Tiles 周り) の遅延ロード。初回の Sight Mode 起動時に 1 回だけ読み込む。
// このファイルは cesium を静的 import しない (動的 import 先の SightView だけが cesium に依存する)。
type SightViewModule = typeof import('../components/Cesium/SightView')

let loading: Promise<SightViewModule> | undefined

export function loadSightView(): Promise<SightViewModule> {
  // dev 専用: 失敗時の UI 確認用 (window.__failSightLoad = true)。本番ビルドでは除去される
  if (import.meta.env.DEV && (window as unknown as { __failSightLoad?: boolean }).__failSightLoad) {
    return Promise.reject(new Error('simulated load failure'))
  }
  loading ??= import('../components/Cesium/SightView').catch((e) => {
    loading = undefined // 失敗したら次回再試行できるようにする
    throw e
  })
  return loading
}
