/** Mapbox の建物フィーチャ (フットプリント + 高さ) */
export interface BuildingCandidate {
  geometry: { type: 'Polygon'; coordinates: number[][][] } | { type: 'MultiPolygon'; coordinates: number[][][][] }
  /** 屋根の高さ (m) */
  height: number
  /** 建物の下端の高さ (m)。浮いた部分 (渡り廊下など) 用 */
  minHeight: number
}

/** メルカトル座標 (Mapbox の MercatorCoordinate と同じ 0..1 の単位。z も同じ単位) */
export interface MercatorXYZ {
  x: number
  y: number
  z: number
}

const SAMPLES = 200

function inRing(lng: number, lat: number, ring: number[][]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function inPolygon(lng: number, lat: number, rings: number[][][]): boolean {
  if (!rings.length || !inRing(lng, lat, rings[0])) return false
  return !rings.slice(1).some((hole) => inRing(lng, lat, hole)) // 穴 (中庭) は除く
}

type BBox = [number, number, number, number] // minX, minY, maxX, maxY

function geometryBBox(g: BuildingCandidate['geometry']): BBox {
  const box: BBox = [Infinity, Infinity, -Infinity, -Infinity]
  const rings = g.type === 'Polygon' ? [g.coordinates[0]] : g.coordinates.map((p) => p[0])
  for (const ring of rings) {
    for (const [x, y] of ring ?? []) {
      if (x < box[0]) box[0] = x
      if (y < box[1]) box[1] = y
      if (x > box[2]) box[2] = x
      if (y > box[3]) box[3] = y
    }
  }
  return box
}

/** 線分 (x0,y0)-(x1,y1) が bbox と交わるか (Liang-Barsky) */
function segmentHitsBBox(x0: number, y0: number, x1: number, y1: number, b: BBox): boolean {
  let t0 = 0
  let t1 = 1
  const dx = x1 - x0
  const dy = y1 - y0
  const p = [-dx, dx, -dy, dy]
  const q = [x0 - b[0], b[2] - x0, y0 - b[1], b[3] - y0]
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return false
    } else {
      const t = q[i] / p[i]
      if (p[i] < 0) t0 = Math.max(t0, t)
      else t1 = Math.min(t1, t)
      if (t0 > t1) return false
    }
  }
  return true
}

export function pointInBuilding(lng: number, lat: number, g: BuildingCandidate['geometry']): boolean {
  return g.type === 'Polygon'
    ? inPolygon(lng, lat, g.coordinates)
    : g.coordinates.some((rings) => inPolygon(lng, lat, rings))
}

/**
 * タップした視線 (カメラ → 地面ヒット点) を建物の上から下へたどり、最初に建物の中へ入る点を返す。
 * 屋根をタップしたときは屋根上の点、壁をタップしたときは壁の位置になる。どの建物にも当たらなければ undefined。
 *
 * Mapbox の click イベントの lngLat は視線と地面 (高さ 0) の交点なので、
 * 3D 建物は素通りして建物の奥の地面が選ばれてしまう。その補正に使う。
 *
 * @param camera カメラ位置 (メルカトル座標)
 * @param ground 視線が地面に当たる点 (メルカトル座標の x, y)
 * @param metersPerUnit メルカトル 1 単位あたりの m (= 1 / meterInMercatorCoordinateUnits)
 * @param unproject メルカトル x, y → [lng, lat]
 */
export function pickBuildingPoint(
  camera: MercatorXYZ,
  ground: { x: number; y: number },
  metersPerUnit: number,
  candidates: BuildingCandidate[],
  unproject: (x: number, y: number) => [number, number],
): { lng: number; lat: number; altitude: number } | undefined {
  const camAlt = camera.z * metersPerUnit
  let best: { lng: number; lat: number; altitude: number } | undefined
  // 視線を真上から見た線分。これと重ならない建物は高さ方向のサンプリングを省く (候補が数千件になりうるため)
  const [cx, cy] = unproject(camera.x, camera.y)
  const [gx, gy] = unproject(ground.x, ground.y)

  for (const c of candidates) {
    if (!segmentHitsBBox(cx, cy, gx, gy, geometryBBox(c.geometry))) continue
    const top = Math.min(c.height, camAlt)
    if (!(top > c.minHeight)) continue
    for (let i = 0; i <= SAMPLES; i++) {
      const alt = top - ((top - c.minHeight) * i) / SAMPLES
      const s = (camAlt - alt) / camAlt // カメラ (0) から地面 (1) への進み具合
      const [lng, lat] = unproject(
        camera.x + (ground.x - camera.x) * s,
        camera.y + (ground.y - camera.y) * s,
      )
      if (pointInBuilding(lng, lat, c.geometry)) {
        // カメラに近い (=高い) 当たりを優先
        if (!best || alt > best.altitude) best = { lng, lat, altitude: alt }
        break
      }
    }
  }
  return best
}

/** 指定の点を含む建物のうち最も高いものの高さ (m)。どの建物にも含まれなければ undefined */
export function buildingHeightAt(lng: number, lat: number, candidates: BuildingCandidate[]): number | undefined {
  let best: number | undefined
  for (const c of candidates) {
    if (best !== undefined && c.height <= best) continue
    if (pointInBuilding(lng, lat, c.geometry)) best = c.height
  }
  return best
}
