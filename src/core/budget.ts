// 3D Tiles のメモリ予算。Cesium 既定は cacheBytes 512MB + 超過 512MB で、実測では PLATEAU 単独でも 620MB を超えた。
// cacheBytes は「描画に使っていないタイルをこの量まで残す」目標値 (視界内のタイルは超えても保持される)。
// import type のみ。cesium には依存しない。
const mobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)

export const TILE_CACHE_BYTES = (mobile ? 128 : 256) * 1024 * 1024
export const TILE_CACHE_OVERFLOW_BYTES = (mobile ? 64 : 128) * 1024 * 1024
