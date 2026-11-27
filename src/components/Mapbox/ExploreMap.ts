import mapboxgl from 'mapbox-gl'
import { env } from '../../env'
import { SITES } from '../../config'
import { buildingHeightAt, pickBuildingPoint, type BuildingCandidate } from '../../utils/buildingPick'

export interface ExploreMapHandle {
  map: mapboxgl.Map
  /** altitude: 建物の屋上・壁をタップしたときの、その点の高さ (m)。地面なら undefined */
  onClick(cb: (p: { lat: number; lng: number; altitude?: number }) => void): void
  destroy(): void
}

/** 建物判定専用の非表示ソース。Standard 内部の建物データは querySourceFeatures で読めないため別に持つ */
const PICK_SOURCE = 'pick-buildings'

/**
 * e.lngLat は視線と地面 (高さ 0) の交点なので、斜めから見て屋根をタップすると建物の奥の地面が返る。
 * タップ位置に 3D 建物があれば、視線が建物に当たる点 (屋根の上など) を返す。建物でなければ undefined。
 */
function pickOnBuilding(
  map: mapboxgl.Map,
  e: mapboxgl.MapMouseEvent,
): { lat: number; lng: number; altitude?: number } | undefined {
  // 店名・施設名のアイコンは建物の上に浮いて描かれるため、視線は建物を外れて奥の地面に抜ける。
  // POI はそれ自体が座標を持つので、タップされていればその座標を使う
  const poi = map
    .queryRenderedFeatures(e.point, { target: { featuresetId: 'poi', importId: 'basemap' } })
    .find((f) => f.geometry.type === 'Point')
  if (poi && poi.geometry.type === 'Point') {
    const [lng, lat] = poi.geometry.coordinates
    return { lng, lat }
  }

  // 描画されている建物 (3D 建物) に加えて、元の建物データも候補にする。
  // 東京の高層ビルなどは詳細 3D モデルで描かれ、点クエリでは何も返らないため
  const candidates = toCandidates([
    ...(map.queryRenderedFeatures(e.point, {
      target: { featuresetId: 'buildings', importId: 'basemap' },
    }) as Feat[]),
    ...sourceBuildings(map),
  ])
  if (!candidates.length) return undefined

  const camera = map.getFreeCameraOptions().position
  if (!camera) return undefined
  const ground = mapboxgl.MercatorCoordinate.fromLngLat(e.lngLat)
  const metersPerUnit = 1 / ground.meterInMercatorCoordinateUnits()
  return pickBuildingPoint(camera, ground, metersPerUnit, candidates, (x, y) => {
    const ll = new mapboxgl.MercatorCoordinate(x, y).toLngLat()
    return [ll.lng, ll.lat]
  })
}

type Feat = { geometry: { type: string }; properties?: Record<string, unknown> | null }

/** 元の建物データ (地下を除く)。extrude は見ない: 詳細 3D モデルで描かれる建物は extrude=false だが、高さとフットプリントは持っている */
function sourceBuildings(map: mapboxgl.Map): Feat[] {
  if (!map.getSource(PICK_SOURCE)) return []
  // GeoJSONFeature の型定義は geometry を持たないが、実体は GeoJSON Feature
  return map.querySourceFeatures(PICK_SOURCE, {
    sourceLayer: 'building',
    filter: ['==', ['get', 'underground'], 'false'],
  }) as unknown as Feat[]
}

function toCandidates(features: Feat[]): BuildingCandidate[] {
  const candidates: BuildingCandidate[] = []
  for (const f of features) {
    if (f.geometry.type !== 'Polygon' && f.geometry.type !== 'MultiPolygon') continue
    const props = f.properties ?? {}
    const height = Number(props.height)
    if (!Number.isFinite(height)) continue
    candidates.push({
      geometry: f.geometry as BuildingCandidate['geometry'],
      height,
      minHeight: Number(props.min_height) || 0,
    })
  }
  return candidates
}

/** その地点にある建物の屋上の高さ (m)。建物がない・データ未読み込みなら undefined (マーカーを屋上に出すのに使う) */
export function buildingTopAt(map: mapboxgl.Map, lng: number, lat: number): number | undefined {
  return buildingHeightAt(lng, lat, toCandidates(sourceBuildings(map)))
}

export function createExploreMap(container: HTMLElement): ExploreMapHandle {
  mapboxgl.accessToken = env.mapboxToken
  const start = SITES[0]
  const map = new mapboxgl.Map({
    container,
    // Standard は 3D 建物と主要ランドマーク (東京タワー・スカイツリー等) の 3D モデルを内蔵する
    style: 'mapbox://styles/mapbox/standard',
    center: [start.lon, start.lat],
    zoom: 15.5,
    pitch: 60,
    bearing: 0,
    language: 'ja',
  })
  map.addControl(new mapboxgl.NavigationControl({ visualizePitch: true }), 'bottom-right')

  map.on('load', () => {
    map.addSource(PICK_SOURCE, { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' })
    // タイルを読み込ませるためのレイヤー (何も描かない)
    map.addLayer({
      id: PICK_SOURCE,
      type: 'fill',
      source: PICK_SOURCE,
      'source-layer': 'building',
      minzoom: 15,
      paint: { 'fill-opacity': 0 },
    })
  })

  let clickCb: ((p: { lat: number; lng: number; altitude?: number }) => void) | undefined
  map.on('click', (e) => {
    const p = pickOnBuilding(map, e) ?? e.lngLat
    clickCb?.({ lat: p.lat, lng: p.lng, altitude: 'altitude' in p ? p.altitude : undefined })
  })

  return {
    map,
    onClick: (cb) => (clickCb = cb),
    destroy: () => map.remove(),
  }
}
