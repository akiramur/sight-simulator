export const FLOOR_HEIGHT = 3.0 // 階高 (m)
export const EYE_OFFSET = 1.5 // 床からの目線高 (m)
export const FOV_RANGE = { min: 50, max: 60, default: 55 } // 度
// 上限 150F ≒ 地上 448.5m。東京スカイツリー天望回廊 (450m) まで届く (東京タワー特別展望台 250m ≒ 84F)
export const FLOOR_RANGE = { min: 1, max: 150, default: 15 }

export interface Site {
  id: string
  name: string
  lon: number
  lat: number
  heading: number // 初期方位 (度)
  /** 地点を選んだときの初期階数 (未指定なら FLOOR_RANGE.default) */
  floor?: number
  /** false なら Mapbox 地図に青い点を出さない (同じ座標の展望台を重ねないため。パネルの地点選択には出る) */
  marker?: boolean
}

/** 展望台の階数: 展望台の床の高さ + 目線 1.5m に最も近い階 ((階-1)×3m + 1.5m)。誤差は 1.5m 以内 */
export const deckFloor = (deckMeters: number) => Math.round(deckMeters / FLOOR_HEIGHT + 1)

export const SITES: Site[] = [
  { id: 'tokyo', name: '東京駅周辺', lon: 139.7671, lat: 35.6812, heading: 270 },
  // 超高層ビルの敷地内ではなく、開けた地面 (タイル表面≒地面) の地点。西新宿の超高層街の中
  { id: 'shinjuku', name: '新宿（西新宿の超高層街）', lon: 139.692477, lat: 35.68852, heading: 270 },
  { id: 'minatomirai', name: '横浜みなとみらい', lon: 139.638, lat: 35.455, heading: 270 },
  // 展望台 (高さは地上からの概数)。多くのタワーは富士山方向 (西南西 ≒ 250°) が見どころ。
  // 同じ座標に複数の階を置くので、2 件目以降は地図に青い点を出さない (marker: false)
  { id: 'tokyotower-main', name: '東京タワー 大展望台（約 150m）', lon: 139.745411, lat: 35.658631, heading: 250, floor: deckFloor(150) },
  { id: 'tokyotower-top', name: '東京タワー 特別展望台（約 250m）', lon: 139.745411, lat: 35.658631, heading: 250, floor: deckFloor(250), marker: false },
  { id: 'skytree-deck', name: '東京スカイツリー 天望デッキ（約 350m）', lon: 139.8107, lat: 35.71006, heading: 250, floor: deckFloor(350) },
  { id: 'skytree-galleria', name: '東京スカイツリー 天望回廊（約 450m）', lon: 139.8107, lat: 35.71006, heading: 250, floor: deckFloor(445), marker: false },
]

/** 座標 (と階数) が一致するプリセットを返す。同じ座標に複数ある (展望台) ときは階数も一致するものを優先する */
export function findPreset(lng: number, lat: number, floor?: number, eps = 1e-6): Site | undefined {
  const here = SITES.filter((x) => Math.abs(x.lon - lng) < eps && Math.abs(x.lat - lat) < eps)
  return here.find((x) => floor !== undefined && x.floor === floor) ?? here[0]
}
