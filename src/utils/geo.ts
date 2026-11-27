// Cesium 非依存の地理ユーティリティ (Mapbox 側・単体テストからも使う)
const M_PER_DEG_LAT = 111_320
const toRad = (d: number) => (d * Math.PI) / 180

/** 方位を [0, 360) に正規化 */
export function normalizeHeading(deg: number): number {
  return ((deg % 360) + 360) % 360
}

/** 経緯度を、方位 heading(度, 北=0 東=90) へ distance(m) だけ進めた点 (近距離用の平面近似) */
export function offsetLonLat(
  lon: number,
  lat: number,
  headingDeg: number,
  distance: number,
): { lon: number; lat: number } {
  const h = toRad(headingDeg)
  return {
    lat: lat + (Math.cos(h) * distance) / M_PER_DEG_LAT,
    lon: lon + (Math.sin(h) * distance) / (M_PER_DEG_LAT * Math.cos(toRad(lat))),
  }
}
