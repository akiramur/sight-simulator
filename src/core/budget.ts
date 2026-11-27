// 3D Tiles memory budget. Cesium defaults to cacheBytes 512MB plus 512MB overflow; PLATEAU alone exceeded 620MB in measurements.
// cacheBytes is the target amount of unused tiles to retain; visible tiles may push usage above this value.
// Type-only import; this module does not depend on Cesium at runtime.
const mobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)

export const TILE_CACHE_BYTES = (mobile ? 128 : 256) * 1024 * 1024
export const TILE_CACHE_OVERFLOW_BYTES = (mobile ? 64 : 128) * 1024 * 1024
