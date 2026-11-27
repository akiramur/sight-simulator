// ジオイド高 (GSIGEO2011) の格子を双一次補間する。格子は scripts/gen-geoid-grid.mjs が生成。
export interface GeoidGrid {
  lat0: number
  lon0: number
  step: number
  nLat: number
  nLon: number
  values: number[]
}

/** 格子範囲外は null (呼び出し側が World Terrain にフォールバック) */
export function interpolateGeoid(grid: GeoidGrid, lon: number, lat: number): number | null {
  const EPS = 1e-9 // 格子端の浮動小数点誤差を許容
  const fi = (lat - grid.lat0) / grid.step
  const fj = (lon - grid.lon0) / grid.step
  if (fi < -EPS || fj < -EPS || fi > grid.nLat - 1 + EPS || fj > grid.nLon - 1 + EPS) return null
  const i = Math.max(0, Math.min(Math.floor(fi), grid.nLat - 2))
  const j = Math.max(0, Math.min(Math.floor(fj), grid.nLon - 2))
  const ti = Math.min(1, Math.max(0, fi - i))
  const tj = Math.min(1, Math.max(0, fj - j))
  const v = (a: number, b: number) => grid.values[a * grid.nLon + b]
  return (
    v(i, j) * (1 - ti) * (1 - tj) + v(i, j + 1) * (1 - ti) * tj + v(i + 1, j) * ti * (1 - tj) + v(i + 1, j + 1) * ti * tj
  )
}

let grid: GeoidGrid | undefined

/** 格子 JSON を遅延ロード (Mapbox の初期表示に含めない) */
export async function loadGeoidGrid(): Promise<GeoidGrid> {
  grid ??= (await import('../data/geoid-kanto.json')).default as GeoidGrid
  return grid
}

/** loadGeoidGrid 後に使う同期版。未ロードなら null */
export function geoidAt(lon: number, lat: number): number | null {
  return grid ? interpolateGeoid(grid, lon, lat) : null
}
